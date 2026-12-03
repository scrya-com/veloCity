// Night City: the repository as a city seen from above. Folders are blocks laid out as a treemap whose cuts are
// the streets; files are buildings that grow a floor at a time as they change; contributors drive between them,
// leaving light trails. Same interface as the lantern World (see ../world/world.js), so Player and HUD drive
// either. Deliberately clear: no fog, no haze, bloom only on lights.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { RepoTree } from '../sim/tree.js';
import { Sky } from '../world/sky.js';
import { Soundscape } from '../world/audio.js';
import { CameraRig } from '../world/camera.js';
import { actorColor } from '../world/palette.js';
import { layoutCity, tryPlace, StreetGraph } from './layout.js';
import { Buildings } from './buildings.js';
import { Streets, districtColor } from './streets.js';
import { Car } from './cars.js';
import { Tripod, aiFamily } from './tripod.js';

const MAX_VISITS_PER_COMMIT = 7;
// a "heavy" city drives fewer cars further and keeps the rest of the work as flashes on the roofs
const HEAVY_FILES = 6000;
// at most this many cars on the road; the least recently busy park up and leave first
const MAX_CARS = 40;
const MAX_CARS_HEAVY = 18;
// after a seek, the last few people at work start out in the city
const SEEK_DRIVERS = 5;
// zoomed out past this (world units on screen, vertically) the city turns into a map
const MAP_FROM = 55;
const MAP_FULL = 95;
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const HEADLIGHTS = 6;
const SEARCHLIGHTS = 3;
const WHITE = new THREE.Color(1, 1, 1);
const tmpV = new THREE.Vector3();

export class CityWorld {
  constructor(container) {
    this.kind = 'city';
    this.look = 'city';
    this.container = container;
    this.timeScale = 1;
    this.clock = 0;

    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }));
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(r.domElement);

    const scene = (this.scene = new THREE.Scene());
    const hemi = new THREE.HemisphereLight(0x51666e, 0x050607, 0.42);
    this.hemi = hemi;
    this.ambient = new THREE.AmbientLight(0x8090a0, 0.35);
    scene.add(hemi, this.ambient);
    // sun or moon: one shadow-casting light that follows the view
    const sun = (this.sun = new THREE.DirectionalLight(0x9fb4c8, 0.3));
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.02;
    scene.add(sun, sun.target);

    // a few cars carry real light: headlamp beams that light the road ahead of them
    this.headlights = [];
    for (let i = 0; i < HEADLIGHTS; i++) {
      const l = new THREE.SpotLight(0xffffff, 0, 9, 0.62, 0.75, 1.3);
      scene.add(l, l.target);
      this.headlights.push(l);
    }
    // tripods carry searchlights; in blackout they are most of the light there is
    this.searchlights = [];
    for (let i = 0; i < SEARCHLIGHTS; i++) {
      const l = new THREE.SpotLight(0xffffff, 0, 60, 0.3, 0.55, 1.1);
      if (i === 0) {
        // the first one throws shadows: buildings cast long shadows away from the machine
        l.castShadow = true;
        l.shadow.mapSize.set(1024, 1024);
        l.shadow.bias = -0.0008;
        l.shadow.normalBias = 0.03;
        l.shadow.camera.near = 0.5;
      }
      scene.add(l, l.target);
      this.searchlights.push(l);
    }
    // Lights: on (the city as lit by its sky), or out (blackout: only what something shines on can be seen)
    this.lightsOut = false;
    try {
      this.lightsOut = localStorage.getItem('lanternwork.lights') === 'out';
    } catch {}
    this.dark = this.lightsOut ? 1 : 0;

    this.rig = new CameraRig(r.domElement);
    this.sky = new Sky(scene, { hemi, rim: sun });
    this.sky.fx = 0;
    this.sky.apply(1);
    this.streets = new Streets(scene);
    this.buildings = new Buildings(scene);
    this.sound = new Soundscape();

    this.tree = new RepoTree({ onFileAdded: (f) => this.buildings.add(f) });
    this.plan = null;
    this.graph = null;
    this.version = 0;
    this.travellers = new Map();
    // AI help walks the city as a tripod (toggle with the HUD's AI button, or T)
    this.tripods = true;
    try {
      this.tripods = localStorage.getItem('lanternwork.tripods') !== 'off';
    } catch {}
    this.actors = new Map();
    this.listeners = new Set();

    this.composer = new EffectComposer(r);
    this.composer.addPass(new RenderPass(scene, this.rig.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.32, 0.25, 0.92);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.raycaster = new THREE.Raycaster();
    this.pointer = null;
    r.domElement.addEventListener('pointermove', (e) => {
      const rect = r.domElement.getBoundingClientRect();
      this.pointer = { x: ((e.clientX - rect.left) / rect.width) * 2 - 1, y: -((e.clientY - rect.top) / rect.height) * 2 + 1, cx: e.clientX, cy: e.clientY };
    });
    r.domElement.addEventListener('pointerleave', () => (this.pointer = null));

    // district names over the map
    this.mapLabels = document.createElement('div');
    this.mapLabels.className = 'city-map-labels';
    container.appendChild(this.mapLabels);
    this.labelEls = new Map();
    this.map = 0;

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
    this.sky.setAspect(w / h);
    this.size = { w, h };
  }

  setLook() {
    this.emit('look', this.look);
  }

  reset() {
    for (const t of this.travellers.values()) t.dispose(this.scene);
    this.travellers.clear();
    this.lastSeen?.clear();
    this.actors.clear();
    this.buildings.clear();
    this.streets.clear();
    this.tree.reset();
    this.plan = null;
    this.graph = null;
    for (const e of this.labelEls.values()) e.remove();
    this.labelEls.clear();
    this.emit('reset');
  }

  /** Re-plan the city, and rebuild streets and routing only if the street plan actually changed. */
  replan() {
    this.tree.dirty = false;
    this.needPlan = false;
    this.lastPlan = this.clock;
    const plan = layoutCity(this.tree);
    if (!this.plan || plan.signature !== this.plan.signature) {
      this.graph = new StreetGraph(plan);
      this.version++;
    } else this.graph.plan = plan;
    this.plan = plan;
    this.streets.rebuild(plan);
    // let the viewer zoom out until the whole city fits
    this.rig.maxHeight = Math.max(400, Math.max(plan.W / this.rig.aspect, plan.H) * 1.6);
    // buildings with new plots slide there, then drop off the per-frame list
    for (const f of plan.moved) this.buildings.wake(f);
  }

  /** Make sure every changed file has a plot: a free one in its block if possible, else re-plan. */
  place(results, now) {
    let need = !this.plan;
    for (const r of results) if (r.op === 'rename' && r.from) r.node.carried = true;
    for (const r of results)
      if (r.op !== 'delete' && !tryPlace(r.node)) {
        r.node.unplaced = true;
        need = true;
      }
    // re-planning a big city takes tens of milliseconds: do it at most a few times a second (cars wait for
    // their building's plot meanwhile), and while seeking only once at the end
    if (need && (now && (!this.plan || this.clock - (this.lastPlan ?? -1e9) > this.planGap))) this.replan();
    else if (need) this.needPlan = true;
  }

  settle() {
    if (this.needPlan || !this.plan) this.replan();
    this.needPlan = false;
    for (const t of this.travellers.values()) t.placeAt(t.pos.x, t.pos.z, this.graph);
    // the last few people at work are on the road where they left off
    const recent = [...this.actors.values()].sort((a, b) => b.order - a.order).slice(0, SEEK_DRIVERS);
    for (const a of recent) {
      const at = this.lastSeen?.get(a.actor.id);
      if (!at?.target || this.travellers.has(this.travellerKey(a.actor))) continue;
      const t = this.traveller(a.actor);
      t.placeAt(at.target.x, at.target.z, this.graph);
      t.fresh = false;
      t.lastActive = this.clock;
      t.presence = 1;
    }
    this.lastSeen?.clear();
    this.tree.relax(0, true);
    // a silent replay touched everything "now": age each building by how long ago (in repository time) its file
    // last changed, a day to a second, so only the latest work keeps its lights on
    for (const f of this.tree.files.values()) {
      if (!f.dying) f.scale = 1;
      if (f.touchedAt != null && this.newestT) f.lastTouched = this.clock - (this.newestT - f.touchedAt) / 864e5;
      f.touchedAt = null;
    }
    this.newestT = 0;
    this.buildings.wakeAll();
    this.sky.snap();
    const c = this.focus();
    if (c) {
      this.rig.goal.copy(c.center);
      this.rig.target.copy(c.center);
    }
  }

  /** One tripod per AI assistant (every Copilot identity is the same machine); a car per person. */
  travellerKey(actor) {
    const fam = this.tripods ? aiFamily(actor) : null;
    return fam ? `ai:${fam}` : actor.id;
  }

  setLightsOut(on) {
    this.lightsOut = on;
    try {
      localStorage.setItem('lanternwork.lights', on ? 'out' : 'on');
    } catch {}
    this.emit('lights', on);
  }

  setTripods(on) {
    this.tripods = on;
    try {
      localStorage.setItem('lanternwork.tripods', on ? 'on' : 'off');
    } catch {}
    // send the other kind home; the next commit brings the new one
    for (const t of this.travellers.values()) if ((t.kind === 'tripod') !== on && t.kind === 'tripod') t.sendHome = true;
    this.emit('tripods', on);
  }

  traveller(actor) {
    const key = this.travellerKey(actor);
    let t = this.travellers.get(key);
    if (t && t.gone) {
      t.dispose(this.scene);
      this.travellers.delete(key);
      t = null;
    }
    if (!t) {
      t = key.startsWith('ai:') ? new Tripod(actor, actorColor(actor), this.scene) : new Car(actor, actorColor(actor), this.scene);
      this.travellers.set(key, t);
      t.fresh = true;
    }
    t.actor = actor;
    return t;
  }

  credit(actor, n, order = 0) {
    let a = this.actors.get(actor.id);
    if (!a) this.actors.set(actor.id, (a = { actor, color: actorColor(actor), changes: 0, lastActive: 0, order: 0 }));
    a.actor = actor;
    a.changes += n;
    a.lastActive = this.clock;
    a.order = order;
  }

  get planGap() {
    return Math.min(1.5, this.tree.files.size / 8000);
  }

  activeCars() {
    let n = 0;
    for (const t of this.travellers.values()) if (!t.leaving && !t.gone && t.kind !== 'tripod') n++;
    return n;
  }

  get heavy() {
    return this.tree.files.size > HEAVY_FILES;
  }

  /** V: pull back to the whole city as a map, or back down to the work. */
  overview() {
    if (!this.plan) return;
    const whole = Math.max(this.plan.W / this.rig.aspect, this.plan.H) * 1.05 + 8;
    if (this.rig.goalHeight > whole * 0.8) {
      this.rig.resumeFollow();
      return;
    }
    this.rig.goal.set(0, 0, 0);
    this.rig.goalHeight = whole;
    this.rig.follow = false;
    this.rig.manualUntil = Infinity;
  }

  applyCommit(commit, { visual }) {
    const results = [];
    for (const ch of commit.changes) {
      const res = this.tree.apply(ch);
      if (res) results.push(res);
    }
    if (!results.length) return;
    this.place(results, visual);
    this.sky.setCommitTime(commit.t, commit.tz);
    const people = [commit.actor, ...(commit.coActors ?? [])];
    const share0 = Math.ceil(results.length / people.length);
    this.commitOrder = (this.commitOrder ?? 0) + 1;
    people.forEach((a, i) => this.credit(a, Math.max(0, Math.min(share0, results.length - i * share0)), this.commitOrder));

    if (!visual) {
      // silent (seeking, or a backlog): the buildings change, but nobody drives
      for (const r of results) {
        if (r.from) r.node.churn = r.from.churn ?? 0;
        this.buildings.touch(r.node, r.op, this.clock, true);
        r.node.touchedAt = commit.t;
        this.newestT = Math.max(this.newestT ?? 0, commit.t);
        if (r.op === 'delete') this.buildings.release(r.node);
        if (r.from) this.buildings.release(r.from);
      }
      const last = results[results.length - 1].node;
      for (const a of people) {
        this.lastSeen ??= new Map();
        this.lastSeen.set(a.id, last);
        // drivers already on the road jump to where their work was
        const t = this.travellers.get(this.travellerKey(a));
        if (t && !t.gone) {
          t.placeAt(last.target.x, last.target.z, this.graph);
          t.queue.length = 0;
          t.job = null;
          t.lastActive = this.clock;
          t.changes += results.length;
          t.lastCommit = commit;
        }
      }
      return;
    }

    // a heavy city with its roads full: the work lights up where it lands, without another car
    const cap = this.heavy ? MAX_CARS_HEAVY : MAX_CARS;
    const machine = this.tripods && people.some((a) => aiFamily(a));
    if (!machine && !this.travellers.has(this.travellerKey(commit.actor)) && this.activeCars() >= cap) {
      for (const r of results) this.remoteTouch(r);
      const team = people.map((a) => ({ actor: a, color: actorColor(a) }));
      this.emit('commit-visual', { commit, traveller: { ...team[0], team }, results });
      return;
    }

    const team = people.map((a) => this.traveller(a));
    const lead = team[0];
    lead.team = team;
    lead.lastCommit = commit;
    for (const t of team) t.lastActive = this.clock;


    for (const r of results) {
      if (r.op === 'add') r.node.awaiting = true;
      if (r.op === 'rename' && r.from) r.node.churn = r.from.churn ?? 0;
      if (r.op === 'delete') r.node.hold = true;
      if (r.from) r.from.hold = true;
    }

    // new drivers start a block away from the work rather than crossing the whole city
    const n0 = results[0].node;
    team.forEach((t) => {
      if (t.fresh) {
        const a = Math.random() * Math.PI * 2;
        t.placeAt(n0.target.x + Math.cos(a) * 4, n0.target.z + Math.sin(a) * 4, this.graph);
        t.fresh = false;
      }
    });

    const ordered = this.route(lead.pos, results);
    const per = Math.ceil(ordered.length / team.length);
    team.forEach((t, k) => {
      const part = ordered.slice(k * per, (k + 1) * per);
      t.changes += part.length;
      part.forEach((r, i) => {
        if (i < (this.heavy ? 3 : MAX_VISITS_PER_COMMIT) && t.queue.length < (this.heavy ? 8 : 24)) t.enqueue({ node: r.node, op: r.op, from: r.from, commit });
        else this.remoteTouch(r);
      });
    });
    this.emit('commit-visual', { commit, traveller: lead, results });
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

  remoteTouch(r) {
    r.node.awaiting = r.node.hold = false;
    if (r.from) r.from.hold = false;
    this.buildings.touch(r.node, r.op, this.clock);
  }

  nearness(x, z) {
    const c = this.rig.target;
    return Math.max(0, 1 - Math.hypot(x - c.x, z - c.z) / (this.rig.height * 0.9));
  }

  arrive(t, job) {
    const n = job.node;
    n.awaiting = n.hold = false;
    if (job.from) job.from.hold = false;
    this.buildings.touch(n, job.op, this.clock);
    if (t.kind === 'tripod') this.buildings.ray(n, this.clock);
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
    // follow the most recent work, not every car on the map
    const recent = [...this.travellers.values()]
      .filter((t) => !t.leaving && this.clock - t.lastActive < 3)
      .sort((a, b) => b.lastActive - a.lastActive)
      .slice(0, 1);
    for (const t of recent) {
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
      if (!this.plan) return null;
      minX = -this.plan.W / 2;
      maxX = this.plan.W / 2;
      minZ = -this.plan.H / 2;
      maxZ = this.plan.H / 2;
    }
    const size = Math.max(maxX - minX, maxZ - minZ, 6);
    return { center: new THREE.Vector3((minX + maxX) / 2, 0, (minZ + maxZ) / 2), size };
  }

  hover() {
    if (!this.pointer) return null;
    for (const t of this.travellers.values()) {
      if (t.presence < 0.3) continue;
      tmpV.copy(t.pos).setY(0.1).project(this.rig.camera);
      const px = ((tmpV.x + 1) / 2) * this.size.w;
      const py = ((1 - tmpV.y) / 2) * this.size.h;
      if (Math.hypot(px - this.pointer.cx, py - this.pointer.cy) < 14) return { traveller: t, x: this.pointer.cx, y: this.pointer.cy };
    }
    this.raycaster.setFromCamera(this.pointer, this.rig.camera);
    const hit = this.raycaster.intersectObject(this.buildings.mesh, false)[0];
    if (hit && hit.instanceId != null) {
      const node = this.buildings.pick(hit.instanceId);
      if (node) return { node, x: this.pointer.cx, y: this.pointer.cy };
    }
    return null;
  }

  update(dt) {
    this.clock += dt;
    if (this.needPlan && this.clock - (this.lastPlan ?? -1e9) > this.planGap) this.replan();
    // buildings ease to their plots themselves (only the ones that moved), see Buildings.update
    this.sound.tick(dt);

    const rush = Math.max(1, Math.min(3, this.rushFactor ?? 1));
    const ctx = { dt, now: this.clock, rush, graph: this.graph, version: this.version, onArrive: (t, job) => this.arrive(t, job) };
    // too many cars: the least recently busy idle ones park up and leave
    const cap = this.heavy ? MAX_CARS_HEAVY : MAX_CARS;
    if (this.travellers.size > cap) {
      const idle = [...this.travellers.values()].filter((t) => !t.job && !t.queue.length && !t.leaving).sort((a, b) => a.lastActive - b.lastActive);
      for (let i = 0; i < Math.min(idle.length, this.travellers.size - cap); i++) idle[i].sendHome = true;
    }
    for (const [id, t] of this.travellers) {
      t.update(ctx);
      if (t.gone) {
        t.dispose(this.scene);
        this.travellers.delete(id);
      }
    }
    // the map: how far zoomed out we are, 0 on the street to 1 seeing districts
    const map = (this.map = smooth(MAP_FROM, MAP_FULL, this.rig.height));
    // blackout fades in and out over a second or so
    const dark = (this.dark += ((this.lightsOut ? 1 : 0) - this.dark) * (1 - Math.exp(-dt * 2.2)));
    const lit = map > 0.9 ? [] : [...this.travellers.values()]
      .filter((t) => t.presence > 0.05 && t.kind !== 'tripod')
      .sort((a, b) => b.lastActive - a.lastActive)
      .slice(0, this.heavy && dark < 0.5 ? 3 : HEADLIGHTS);
    this.headlights.forEach((l, i) => {
      const t = lit[i];
      l.intensity = t ? (5 + 22 * dark) * t.presence : 0;
      if (t) {
        const s = t.mapScale ?? 1;
        const fx = Math.sin(t.heading);
        const fz = Math.cos(t.heading);
        l.color.copy(t.color).lerp(WHITE, 0.6 + 0.2 * dark);
        l.position.set(t.group.position.x + fx * 0.25 * s, 0.4 * s, t.group.position.z + fz * 0.25 * s);
        l.target.position.set(t.group.position.x + fx * 3 * s, 0, t.group.position.z + fz * 3 * s);
        l.distance = (8 + 4 * dark) * s;
      }
    });
    // searchlights go to the tripods at work
    const machines = [...this.travellers.values()].filter((t) => t.kind === 'tripod' && t.presence > 0.05).slice(0, SEARCHLIGHTS);
    this.searchlights.forEach((l, i) => {
      const t = machines[i];
      // with the lights on it is a faint pool at night only, so the city looks as it always has
      const night = this.sky.material.uniforms.uNight.value;
      l.intensity = t ? (12 * night * (1 - dark) + 280 * dark) * t.presence * (1 + 0.6 * t.fire) * (1 - map * 0.8) : 0;
      if (t) {
        t.darkness = dark;
        l.color.copy(t.color).lerp(WHITE, 0.55);
        l.position.copy(t.eyeWorld);
        l.target.position.copy(t.search);
        l.distance = 60 * Math.max(1, t.scale / 2);
      }
      if (i === 0) l.castShadow = dark > 0.05 && map < 0.5;
    });
    for (const t of machines.slice(SEARCHLIGHTS)) t.darkness = dark;

    this.buildings.update(dt, this.clock);
    const focus = this.focus();
    this.rig.update(dt, focus);
    this.sky.update(dt);

    // night drives the window lights, lamps and the reflections in the glass
    const night = this.sky.material.uniforms.uNight.value;
    const su = this.sky.material.uniforms;
    const bu = this.buildings.uniforms;
    bu.uNight.value = night;
    bu.uSkyLo.value.copy(su.uBot.value).multiplyScalar(1.4);
    bu.uSkyHi.value.copy(su.uTop.value).multiplyScalar(1.4);
    bu.uRay.value.copy(this.rig.viewDir).negate();
    this.streets.setNight(night);
    this.streets.setDark(dark);
    this.streets.setMap(map);
    bu.uDark.value = dark;
    bu.uFar.value = map > 0.5 ? 1 : 0;
    bu.uMap.value = map;
    // cars become markers you can still see from the map; shadows and glow are only worth it up close
    const carScale = 1 + 3 * map * (this.rig.height / MAP_FULL);
    for (const t of this.travellers.values()) t.mapScale = carScale;
    this.sun.castShadow = map < 0.5;
    this.bloom.enabled = map < 0.9;
    this.bloom.strength = (0.32 + 0.25 * dark) * (1 - map);
    // by day the city is concrete and glass in sunlight; by night it is its windows and lamps
    const day = 1 - night;
    // in blackout almost nothing is left of the sky's light, except a little on the map so it stays a map
    const keep = 1 - dark * (0.97 - 0.5 * map);
    this.sun.intensity = (0.15 + 2.4 * day) * keep;
    this.hemi.intensity = (0.3 + 1.0 * day) * keep;
    this.ambient.intensity = (0.3 + 0.35 * day + 0.5 * map) * keep;
    this.sky.backdrop.visible = dark < 0.6;
    this.renderer.setClearColor(0x010203, 1);

    // the shadow camera covers what is on screen
    const tgt = this.rig.target;
    const span = this.rig.height * Math.max(1, this.rig.aspect) * 0.75 + 4;
    this.sun.target.position.copy(tgt);
    this.sun.position.set(tgt.x - 30, 45, tgt.z + 18);
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -span;
    sc.right = sc.top = span;
    sc.near = 1;
    sc.far = 140;
    sc.updateProjectionMatrix();

    this.composer.render();
    this.updateLabels(map);
  }

  /** District names on the map: top-level folders, and their big sub-folders when there is room. */
  updateLabels(map) {
    if (map < 0.02 || !this.plan) {
      if (this.mapLabels.style.display !== 'none') this.mapLabels.style.display = 'none';
      return;
    }
    this.mapLabels.style.display = '';
    this.mapLabels.style.opacity = map.toFixed(2);
    const pxPerUnit = this.size.h / this.rig.height;
    const cands = [];
    for (const d of this.tree.root.dirs.values()) {
      if (!d.rect) continue;
      cands.push({ d, depth: 1 });
      for (const c of d.dirs.values()) if (c.rect) cands.push({ d: c, depth: 2 });
    }
    const placed = [];
    const seen = new Set();
    for (const c of cands) {
      const R = c.d.rect;
      const wpx = (R.x1 - R.x0) * pxPerUnit;
      const hpx = (R.z1 - R.z0) * pxPerUnit;
      const span = Math.min(wpx, hpx);
      c.size = c.depth === 1 ? Math.min(30, span * 0.16) : Math.min(15, span * 0.12);
      c.span = span;
    }
    cands.sort((a, b) => a.depth - b.depth || b.span - a.span);
    for (const c of cands) {
      if (c.size < (c.depth === 1 ? 10 : 9.5)) continue;
      const R = c.d.rect;
      const p = this.project({ x: (R.x0 + R.x1) / 2, y: 0, z: (R.z0 + R.z1) / 2 });
      if (!p.visible) continue;
      // sub-folders stay out of their parent's name, and nothing overlaps
      const w = c.d.name.length * c.size * 0.62 + 12;
      const h = c.size * 1.4;
      const box = { x0: p.x - w / 2, x1: p.x + w / 2, y0: p.y - h / 2, y1: p.y + h / 2 };
      if (placed.some((b) => b.x0 < box.x1 && box.x0 < b.x1 && b.y0 < box.y1 && box.y0 < b.y1)) continue;
      placed.push(box);
      const key = c.d.path ?? c.d.name;
      seen.add(key);
      let e = this.labelEls.get(key);
      if (!e) {
        e = document.createElement('div');
        e.className = `city-map-label d${c.depth}`;
        e.textContent = c.d.name;
        e.style.setProperty('--tint', `#${districtColor(c.d).offsetHSL(0, 0.1, 0.22).getHexString()}`);
        this.mapLabels.appendChild(e);
        this.labelEls.set(key, e);
      }
      e.style.display = '';
      e.style.fontSize = `${c.size.toFixed(1)}px`;
      e.style.transform = `translate(${(p.x - w / 2).toFixed(0)}px, ${(p.y - h / 2).toFixed(0)}px)`;
      e.style.width = `${w.toFixed(0)}px`;
    }
    for (const [k, e] of this.labelEls) if (!seen.has(k) && e.style.display !== 'none') e.style.display = 'none';
  }

  project(v) {
    tmpV.copy(v).project(this.rig.camera);
    return { x: ((tmpV.x + 1) / 2) * this.size.w, y: ((1 - tmpV.y) / 2) * this.size.h, visible: tmpV.z < 1 && Math.abs(tmpV.x) < 1.1 && Math.abs(tmpV.y) < 1.1 };
  }
}
