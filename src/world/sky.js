// The void takes the colour of the sky at the moment each commit was made, in its author's own time zone:
// dawn commits come in blue-violet, late-afternoon ones gold, midnight ones near black. Colours ease from one
// commit's sky to the next so fast playback never strobes.
//
// Ten keyframes, top / middle / bottom of a sky gradient at a time of day. Colour stops sampled from the
// "Sky Gradient Palettes" set shared by @ercankeskinx (x.com, 2026-12-01).

import * as THREE from 'three';
import { MX_NOISE, AURORA, GODRAYS } from './ported.glsl.js';

const KEYS = [
  { h: 4 + 58 / 60, name: 'Astronomical Dawn', c: [0x0b1026, 0x2d3267, 0x6e5992] },
  { h: 6 + 12 / 60, name: 'Blue Hour', c: [0x1e2a5a, 0x6e86b6, 0xd7c2d1] },
  { h: 6 + 47 / 60, name: 'First Light', c: [0x4b5d9b, 0xd099ac, 0xfed2a5] },
  { h: 8 + 30 / 60, name: 'Morning Haze', c: [0x8eb8e0, 0xd5e2f2, 0xf6eee1] },
  { h: 12 + 4 / 60, name: 'High Noon', c: [0x3080d3, 0x88baed, 0xe8f2fb] },
  { h: 15 + 40 / 60, name: 'Afternoon Gold', c: [0x6ea2d7, 0xd6d3ca, 0xf5c48a] },
  { h: 17 + 55 / 60, name: 'Golden Hour', c: [0xf2bf4d, 0xec824a, 0xa73d54] },
  { h: 18 + 22 / 60, name: 'Sunset Fire', c: [0x2b1b4a, 0xbe4556, 0xfeb45e] },
  { h: 18 + 48 / 60, name: 'Dusk Violet', c: [0x141a3d, 0x6c407d, 0xe48986] },
  { h: 23 + 30 / 60, name: 'Midnight', c: [0x03060f, 0x0f1932, 0x22335e] },
].map((k) => ({ ...k, c: k.c.map((x) => new THREE.Color(x)) }));

// The scene stays a dark, hazy place: skies are dimmed and softened before use.
const MOOD = 0.42;
const DESAT = 0.22;
const NIGHT_HOUR = 23.5;

/** Hour of day (0..24) at `t` (ms) for a UTC offset in minutes; without one, the viewer's own zone. */
export function localHour(t, tz) {
  const offset = tz ?? -new Date(t).getTimezoneOffset();
  const h = (t / 36e5 + offset / 60) % 24;
  return h < 0 ? h + 24 : h;
}

function soften(c) {
  const l = c.r * 0.299 + c.g * 0.587 + c.b * 0.114;
  return c.lerp(new THREE.Color(l, l, l), DESAT).multiplyScalar(MOOD);
}

/** Interpolated sky at an hour, wrapping midnight → dawn. */
export function skyAt(hour) {
  let i = KEYS.findIndex((k) => k.h > hour) - 1;
  if (i === -2) i = KEYS.length - 1; // after the last key
  if (i === -1) i = KEYS.length - 1; // before the first key: still last night
  const a = KEYS[i];
  const b = KEYS[(i + 1) % KEYS.length];
  let span = b.h - a.h;
  let into = hour - a.h;
  if (span <= 0) span += 24;
  if (into < 0) into += 24;
  const f = THREE.MathUtils.smoothstep(into / span, 0, 1);
  const name = f < 0.5 ? a.name : b.name;
  return { name, colors: a.c.map((c, k) => soften(c.clone().lerp(b.c[k], f))) };
}

function starTexture() {
  const w = 1024;
  const cv = document.createElement('canvas');
  cv.width = cv.height = w;
  const g = cv.getContext('2d');
  // faint nebula washes in the red channel, stars in green, both read by the shader
  for (let i = 0; i < 12; i++) {
    const x = Math.random() * w;
    const y = Math.random() * w;
    const r = 160 + Math.random() * 380;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, `rgba(255,0,0,${0.18 + Math.random() * 0.2})`);
    grad.addColorStop(1, 'rgba(255,0,0,0)');
    g.globalCompositeOperation = 'lighter';
    g.fillStyle = grad;
    g.fillRect(0, 0, w, w);
  }
  for (let i = 0; i < 1100; i++) {
    g.fillStyle = `rgba(0,255,0,${Math.random() ** 3 * 0.8 + 0.05})`;
    g.fillRect(Math.random() * w, Math.random() * w, Math.random() < 0.07 ? 2 : 1, 1);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

const vertex = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.9999, 1.0); }`;

const fragment = /* glsl */ `
${MX_NOISE}
${AURORA}
${GODRAYS}
uniform float uTime;
uniform float uAurora;
uniform vec3 uAuroraA;
uniform vec3 uAuroraB;
uniform vec3 uAuroraC;
uniform float uRays;
uniform vec3 uTop;      // sky zenith: the near, lower part of the screen
uniform vec3 uMid;
uniform vec3 uBot;      // sky horizon glow: the far, upper part of the screen
uniform sampler2D uStars;
uniform float uNight;
uniform float uAspect;
uniform vec2 uSun;
uniform vec3 uSunColor;
uniform float uSunGlow;
uniform vec3 uFog;
varying vec2 vUv;
void main() {
  float y = vUv.y;
  vec3 col = y < 0.5 ? mix(uTop, uMid, smoothstep(0.0, 0.5, y)) : mix(uMid, uBot, smoothstep(0.5, 1.0, y));
  vec2 suv = vec2(vUv.x * uAspect, vUv.y);
  vec4 s = texture2D(uStars, suv * 1.1);
  // stay close to the fog colour so anything fading into the haze also fades into the sky behind it
  col = mix(uFog, col, 0.5 + 0.35 * abs(y - 0.5) * 2.0);
  col *= 0.85 + 0.3 * s.r;                       // nebula mottling
  col += vec3(0.75, 0.82, 1.0) * s.g * uNight * 0.55;
  vec2 d = (vUv - uSun) * vec2(uAspect, 1.0);
  float r = length(d);
  // shafts of light from the sun or moon, through the haze behind the islands
  float rays = godrays(vUv, uAspect, uSun, uTime, 0.5, 0.45, 0.25);
  col += uSunColor * rays * exp(-r * 1.3) * uRays;
  col += uSunColor * (smoothstep(0.022, 0.016, r) * 0.9 + exp(-r * 9.0) * uSunGlow);
  // aurora curtains hanging in the far void, coloured by the same sky
  if (uAurora > 0.01) {
    vec2 a = aurora(vUv, uAspect, uTime, 7.0, vec2(0.5, 0.33), 55.0, 45.0, 26.0, 50.0);
    vec3 ac = mix(mix(uAuroraA, uAuroraB, smoothstep(0.0, 0.2, a.y)), uAuroraC, smoothstep(0.4, 0.85, a.y));
    // softened toward the haze so it reads as a distant glow, not a neon band
    col += mix(ac, uFog * 2.0, 0.35) * a.x * 1.44 * uAurora * smoothstep(0.45, 0.75, vUv.y);
  }
  gl_FragColor = vec4(col, 1.0);
}`;

export class Sky {
  constructor(scene, { hemi, rim }) {
    this.scene = scene;
    this.hemi = hemi;
    this.rim = rim;
    this.mode = 'commit'; // 'commit' | 'night'
    this.fx = 1; // aurora and light shafts (the bloom look)
    this.current = skyAt(NIGHT_HOUR).colors.map((c) => c.clone());
    this.target = skyAt(NIGHT_HOUR);
    this.hour = NIGHT_HOUR;
    this.shownHour = NIGHT_HOUR;
    this.name = this.target.name;

    this.material = new THREE.ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      uniforms: {
        uTop: { value: new THREE.Color() },
        uMid: { value: new THREE.Color() },
        uBot: { value: new THREE.Color() },
        uStars: { value: starTexture() },
        uNight: { value: 1 },
        uAspect: { value: 1 },
        uSun: { value: new THREE.Vector2(0.5, 0.8) },
        uSunColor: { value: new THREE.Color() },
        uSunGlow: { value: 0.3 },
        uFog: { value: new THREE.Color() },
        uTime: { value: 0 },
        uAurora: { value: 0.5 },
        uAuroraA: { value: new THREE.Color() },
        uAuroraB: { value: new THREE.Color() },
        uAuroraC: { value: new THREE.Color() },
        uRays: { value: 0.3 },
      },
      depthWrite: false,
      depthTest: false,
      fog: false,
    });
    this.backdrop = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.backdrop.frustumCulled = false;
    this.backdrop.renderOrder = -1000;
    scene.add(this.backdrop);
    scene.background = null;
    this.fogBanks = [];
    this.apply(1);
  }

  setMode(mode) {
    this.mode = mode;
    this.retarget();
  }

  /** A commit just landed (or was replayed silently while seeking). */
  setCommitTime(t, tz) {
    this.hour = localHour(t, tz);
    this.commitTz = tz;
    this.commitT = t;
    this.retarget();
  }

  retarget() {
    this.shownHour = this.mode === 'night' ? NIGHT_HOUR : this.hour;
    this.target = skyAt(this.shownHour);
    this.name = this.mode === 'night' ? 'Night' : this.target.name;
  }

  snap() {
    this.current = this.target.colors.map((c) => c.clone());
    this.apply(1);
  }

  setAspect(a) {
    this.material.uniforms.uAspect.value = a;
  }

  apply(k) {
    this.current.forEach((c, i) => c.lerp(this.target.colors[i], k));
    const [top, mid, bot] = this.current;
    const u = this.material.uniforms;
    u.uTop.value.copy(top);
    u.uMid.value.copy(mid);
    u.uBot.value.copy(bot);
    const light = mid.r * 0.299 + mid.g * 0.587 + mid.b * 0.114;
    const night = 1 - THREE.MathUtils.smoothstep(light, 0.05, 0.22);
    u.uNight.value += (night - u.uNight.value) * k;

    // sun by day, moon by night, arcing across the far edge of the void
    const h = this.shownHour;
    const day = h >= 5 && h < 19.5;
    const p = day ? (h - 5) / 14.5 : ((h - 19.5 + 24) % 24) / 9.5;
    u.uSun.value.set(0.12 + 0.76 * p, 0.7 + 0.2 * Math.sin(Math.PI * p));
    u.uSunColor.value.copy(day ? bot.clone().lerp(new THREE.Color(1, 0.95, 0.85), 0.5).multiplyScalar(1.4) : new THREE.Color(0.55, 0.6, 0.7));
    u.uSunGlow.value = day ? 0.35 : 0.12;
    u.uRays.value = (day ? 0.45 : 0.07) * this.fx;
    // aurora: the library's default violet / green / blue, pulled toward the current sky; strongest at night
    u.uAuroraA.value.set(0xa533f8).lerp(bot.clone().multiplyScalar(1 / MOOD), 0.45).multiplyScalar(0.55);
    u.uAuroraB.value.set(0x22ee88).lerp(mid.clone().multiplyScalar(1 / MOOD), 0.35).multiplyScalar(0.5);
    u.uAuroraC.value.set(0x1694e8).lerp(top.clone().multiplyScalar(1 / MOOD), 0.4).multiplyScalar(0.5);
    u.uAurora.value = (0.06 + 0.26 * u.uNight.value) * this.fx;

    // the rest of the world takes its light from the same sky
    const fog = this.scene.fog;
    if (fog) fog.color.copy(mid).lerp(bot, 0.3);
    u.uFog.value.copy(fog ? fog.color : mid);
    this.hemi.color.copy(top).lerp(mid, 0.5).multiplyScalar(1.6);
    this.hemi.groundColor.copy(bot).multiplyScalar(0.25);
    this.hemi.intensity = 0.35 + light * 2.2;
    this.rim.color.copy(bot).lerp(new THREE.Color(1, 1, 1), 0.2);
    this.rim.intensity = 0.12 + light * 1.4;
    for (const s of this.fogBanks) s.material.color.copy(mid).lerp(bot, 0.5).multiplyScalar(1.5).addScalar(0.06);
  }

  update(dt) {
    this.material.uniforms.uTime.value += dt;
    this.apply(1 - Math.exp(-dt * 1.3));
  }

  /** For the HUD: name, the committer's local time, and the three colours as CSS. */
  get state() {
    return {
      name: this.name,
      mode: this.mode,
      commitT: this.commitT,
      tz: this.commitTz,
      css: this.current.map((c) => `#${c.clone().multiplyScalar(1 / MOOD).getHexString()}`),
    };
  }
}
