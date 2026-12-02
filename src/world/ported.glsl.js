// GLSL ports of effects from the `shaders` engine by Shader Effects Inc. (MIT License, Copyright (c) 2026
// Shader Effects Inc., https://github.com/shader-effects-inc/shaders). Translated by hand from the WGSL that
// its Aurora and Godrays components generate (packages/core/src/__tests__/gpu/__snapshots__); the maths, the
// layer constants and the hash salts are theirs. Adapted to take uv with y up and plain uniforms.

/** MaterialX-style 3D Perlin noise with integer (Bob Jenkins) hashing. Needs GLSL ES 3.0 (WebGL2). */
export const MX_NOISE = /* glsl */ `
float mxFade(float t) { return t * t * t * (t * (t * 6.0 - 15.0) + 10.0); }
uint mxRotl32(uint x, int k) { return (x << uint(k)) | (x >> uint(32 - k)); }
uint mxBjfinal(uint a, uint b, uint c) {
  c ^= b; c -= mxRotl32(b, 14);
  a ^= c; a -= mxRotl32(c, 11);
  b ^= a; b -= mxRotl32(a, 25);
  c ^= b; c -= mxRotl32(b, 16);
  a ^= c; a -= mxRotl32(c, 4);
  b ^= a; b -= mxRotl32(a, 14);
  c ^= b; c -= mxRotl32(b, 24);
  return c;
}
uint mxHashInt3(int x, int y, int z) {
  uint seed = 3735928559u + (3u << 2u) + 13u;
  return mxBjfinal(seed + uint(x), seed + uint(y), seed + uint(z));
}
float mxGrad3(uint hash, float x, float y, float z) {
  uint h = hash & 15u;
  float u = h < 8u ? x : y;
  float inner = (h == 12u || h == 14u) ? x : z;
  float v = h < 4u ? y : inner;
  return ((h & 1u) != 0u ? -u : u) + ((h & 2u) != 0u ? -v : v);
}
float mxNoise3(vec3 p) {
  int X = int(floor(p.x)); int Y = int(floor(p.y)); int Z = int(floor(p.z));
  float fx = p.x - float(X); float fy = p.y - float(Y); float fz = p.z - float(Z);
  float u = mxFade(fx); float v = mxFade(fy); float w = mxFade(fz);
  float v0 = mxGrad3(mxHashInt3(X, Y, Z), fx, fy, fz);
  float v1 = mxGrad3(mxHashInt3(X + 1, Y, Z), fx - 1.0, fy, fz);
  float v2 = mxGrad3(mxHashInt3(X, Y + 1, Z), fx, fy - 1.0, fz);
  float v3 = mxGrad3(mxHashInt3(X + 1, Y + 1, Z), fx - 1.0, fy - 1.0, fz);
  float v4 = mxGrad3(mxHashInt3(X, Y, Z + 1), fx, fy, fz - 1.0);
  float v5 = mxGrad3(mxHashInt3(X + 1, Y, Z + 1), fx - 1.0, fy, fz - 1.0);
  float v6 = mxGrad3(mxHashInt3(X, Y + 1, Z + 1), fx, fy - 1.0, fz - 1.0);
  float v7 = mxGrad3(mxHashInt3(X + 1, Y + 1, Z + 1), fx - 1.0, fy - 1.0, fz - 1.0);
  float s1 = 1.0 - u; float t1 = 1.0 - v; float r1 = 1.0 - w;
  float res = r1 * (t1 * (v0 * s1 + v1 * u) + v * (v2 * s1 + v3 * u))
            + w  * (t1 * (v4 * s1 + v5 * u) + v * (v6 * s1 + v7 * u));
  return 0.982 * res;
}`;

/** Aurora: four drifting curtains with vertical rays. Returns (alpha, colour position 0..1). */
export const AURORA = /* glsl */ `
float auroraPhase(float s, float k, float big) { return fract(sin(s * k) * big) * 6.283185307179586; }
void auroraCurtain(vec2 uv, float aspect, float time, float tOff, float seed, vec2 center,
                   float waviness, float rayDensity, float height, out float alpha, out float colorT) {
  float wx = (uv.x - center.x) * aspect * 2.0;
  float tSlow = time * 0.06 + tOff;
  float n = mxNoise3(vec3(wx * 0.5, tSlow * 0.25, seed * 0.1));
  float wav = waviness * 0.01;
  float path = (1.0 - center.y)
    + (sin(wx * 0.7 + tSlow * 0.4 + auroraPhase(seed, 12.9, 4758.5)) * 0.15
     + sin(wx * 1.6 + tSlow * 0.65 + auroraPhase(seed, 78.2, 2847.1)) * 0.08
     + sin(wx * 2.9 + tSlow * 0.3 + auroraPhase(seed, 41.6, 1593.7)) * 0.04) * wav
    + n * 0.14 * wav;
  float d = uv.y - path;
  float rays = pow(sin((wx + n * 2.5) * (mix(6.0, 20.0, rayDensity * 0.01) * 0.15) + tSlow * 0.1
                       + auroraPhase(seed, 53.7, 3847.2)) * 0.5 + 0.5, 1.5);
  float top = height * 0.01 * mix(0.4, 1.0, rays) * (rays * 0.4 + 0.6);
  colorT = clamp(d / (top + 0.001), 0.0, 1.0);
  alpha = smoothstep(-0.04, 0.015, d) * (1.0 - smoothstep(0.0, top, d)) * rays
        * mix(0.4, 1.0, n * 0.5 + 0.5) * (exp((colorT - 0.2) * (colorT - 0.2) * -6.0) * 0.3 + 1.0);
}
vec2 aurora(vec2 uv, float aspect, float time, float seed, vec2 center, float waviness, float rayDensity,
            float height, float balance) {
  float a1, t1, a2, t2, a3, t3, a4, t4;
  auroraCurtain(uv, aspect, time, 0.0, seed, center, waviness, rayDensity, height, a1, t1);
  auroraCurtain(uv, aspect, time, 3.1, seed + 31.7, center, waviness, rayDensity, height, a2, t2);
  auroraCurtain(uv, aspect, time, 6.7, seed + 63.4, center, waviness, rayDensity, height, a3, t3);
  auroraCurtain(uv, aspect, time, 9.4, seed + 95.1, center, waviness, rayDensity, height, a4, t4);
  float a = a1 + a2 * 0.65 + a3 * 0.45 + a4 * 0.3;
  float avgT = pow((t1 * a1 + t2 * a2 * 0.65 + t3 * a3 * 0.45 + t4 * a4 * 0.3) / (a + 0.001),
                   mix(2.5, 0.4, balance * 0.01));
  return vec2(a, avgT);
}`;

/** Godrays: two layers of noisy angular shafts radiating from a centre. Returns coverage 0..1. */
export const GODRAYS = /* glsl */ `
float godraysHash(vec2 p) {
  uvec2 u = floatBitsToUint(p * vec2(141421360.0, 2718281728.0));
  return float((u.x ^ u.y) * 3141592653u) / 4294967296.0;
}
float godraysValueNoise(vec2 st) {
  vec2 i = floor(st); vec2 f = fract(st);
  float a = godraysHash(i);
  float b = godraysHash(vec2(i.x + 1.0, i.y));
  float c = godraysHash(vec2(i.x, i.y + 1.0));
  float e = godraysHash(vec2(i.x + 1.0, i.y + 1.0));
  vec2 u = f * f * (f * -2.0 + 3.0);
  return mix(mix(a, b, u.x), mix(c, e, u.x), u.y);
}
float godraysShape(float a, float aw, float blend, float r, float freq, float intensity) {
  return mix(pow(godraysValueNoise(vec2(aw * freq, r)), intensity),
             pow(godraysValueNoise(vec2(a * freq, r)), intensity), blend);
}
float godraysLayer(vec4 frame, float t, float spots, float ic, float dens, vec4 sched, vec2 freqs) {
  float rA = frame.w * sched.x - t * sched.y;
  float rB = frame.w * sched.z * (1.0 + spots) - t * sched.w;
  float f = dens * freqs.x;
  return godraysShape(frame.x, frame.y, frame.z, rA, f, ic) * godraysShape(frame.x, frame.y, frame.z, rB, f * freqs.y, ic);
}
float godrays(vec2 uv, float aspect, vec2 center, float time, float density, float intensity, float spotty) {
  vec2 d = uv - center;
  vec2 s = vec2(d.x * aspect, d.y);
  float ang = atan(s.y, s.x);
  float angW = ang - 6.283185307179586 * floor(ang / 6.283185307179586);
  vec4 frame = vec4(ang, angW, smoothstep(-0.15, 0.15, s.x), length(s));
  float t = time * 0.2;
  float spots = 6.5 * abs(spotty);
  float ic = 4.0 - 3.0 * clamp(intensity, 0.0, 1.0);
  float dens = 6.0 * density;
  float l1 = godraysLayer(frame, t, spots, ic, dens, vec4(1.0, 3.0, 0.5, 2.0), vec2(5.0, 4.0));
  float l2 = godraysLayer(frame, t, spots, ic, dens, vec4(1.4, 2.5, 0.7, 1.8), vec2(4.5, 3.5));
  return clamp(l1 + l2 * 0.7, 0.0, 1.0);
}`;
