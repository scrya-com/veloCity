import * as THREE from 'three';

export const FOG_COLOR = new THREE.Color(0x101619);
export const FLAME_COLOR = new THREE.Color(0xff9a45);

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// File families share a hue so a codebase reads as regions of colour.
const EXT_HUES = {
  js: 50, mjs: 50, cjs: 50, jsx: 45, ts: 210, tsx: 200, d: 210,
  py: 135, ipynb: 140, rb: 355, php: 255, java: 25, kt: 275, scala: 0, go: 188, rs: 18, swift: 12,
  c: 228, h: 236, cc: 236, cpp: 236, hpp: 240, m: 230, mm: 230, cs: 285, zig: 32,
  glsl: 312, wgsl: 318, hlsl: 305, metal: 300, frag: 312, vert: 312,
  html: 14, htm: 14, css: 330, scss: 335, less: 335, vue: 150, svelte: 16,
  json: 170, yml: 92, yaml: 92, toml: 100, xml: 60, ini: 100, cfg: 100, lock: 80,
  md: 205, mdx: 205, rst: 205, txt: 210, tex: 220,
  sh: 115, bash: 115, zsh: 115, ps1: 220, bat: 220, mk: 110, cmake: 110,
  png: 270, jpg: 270, jpeg: 270, gif: 270, svg: 265, webp: 270, ico: 270,
  glb: 290, gltf: 290, obj: 290, fbx: 290, usdz: 290,
  ogg: 175, wav: 175, mp3: 175, mp4: 178, mov: 178,
  sql: 195, proto: 160, graphql: 325,
};

const extCache = new Map();
export function extColor(ext) {
  let c = extCache.get(ext);
  if (c) return c;
  const hue = EXT_HUES[ext] ?? hash(ext || 'none') % 360;
  const sat = EXT_HUES[ext] != null ? 0.62 : 0.35;
  c = new THREE.Color().setHSL(hue / 360, sat, ext ? 0.56 : 0.7);
  extCache.set(ext, c);
  return c;
}

const actorCache = new Map();
export function actorColor(actor) {
  let c = actorCache.get(actor.id);
  if (c) return c;
  if (actor.color) c = new THREE.Color(actor.color);
  else {
    const h = hash(actor.id);
    c = new THREE.Color().setHSL((h % 360) / 360, 0.5 + ((h >> 9) % 20) / 100, 0.46 + ((h >> 17) % 12) / 100);
  }
  actorCache.set(actor.id, c);
  return c;
}

export const cssColor = (c) => `#${c.getHexString()}`;

/** Soft radial sprite texture, drawn once. */
export function radialTexture(stops, size = 128) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const g = cv.getContext('2d');
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [o, col] of stops) grad.addColorStop(o, col);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
