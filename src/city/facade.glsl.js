// Facades for the city's buildings.
//
// The glazing is adapted from the glass curtain wall study in `glsl-studies` by Gökay Aydoğan (MIT License,
// Copyright (c) 2026 Gökay Aydoğan, https://github.com/gokayfem/glsl-studies, construction/lib/15_glass_curtain_wall.glsl):
// the integer hash, the "room behind the pane" trick (continue the view ray past the glass to find the floor
// and a ceiling light strip), the warm/cool interior split, the Fresnel mix with the reflection and the spandrel
// band are theirs, reworked for instanced boxes, an orthographic camera and a per-building lit fraction.

export const FACADE_GLSL = /* glsl */ `
float fcRnd(vec2 id) {
  uvec2 p = uvec2(ivec2(floor(id)) + 100000);
  uint v = p.x * 1597334677u ^ p.y * 3812015801u ^ 1013904223u;
  v = (v ^ (v >> 16u)) * 2246822519u;
  return float(v ^ (v >> 13u)) * (1. / 4294967296.);
}
float fcSq(float a) { return a * a; }

// p: facade coordinates in world units (along, up); n: face normal; ray: view ray (camera to surface)
// glass: 1 for a curtain wall, 0 for punched windows in concrete; lit: share of windows lit
// returns albedo in .rgb; writes the emitted light and the "is glass" mask
vec3 facade(vec2 p, vec3 n, vec3 ray, vec3 side, float seed, float glass, float lit, vec3 skyLo, vec3 skyHi,
            vec3 accent, out vec3 glow, out float isGlass) {
  vec2 panel = glass > .5 ? vec2(.26, .3) : vec2(.3, .3);
  vec2 cell = floor(p / panel);
  vec2 uvp = fract(p / panel);
  // the room behind this pane: where the view ray lands a little way inside
  vec3 room = vec3(0., p.y, 0.) + ray * (.22 / max(.16, -dot(ray, n)));
  float y = fract(room.y / panel.y);
  float roomX = (p.x + dot(ray, side) * (.22 / max(.16, -dot(ray, n)))) / panel.x;
  float on = step(fcRnd(cell + seed * 917.), lit);
  float warm = step(.35, fcRnd(vec2(floor(roomX * .56), cell.y) + 17. + seed * 31.));
  vec3 inside = mix(vec3(.55, .72, .8), vec3(1., .66, .36), warm);
  inside = mix(inside, accent, .18);
  float strip = exp(-fcSq((y - .78) / .05)) * smoothstep(.06, .18, fract(roomX * .66)) * (1. - smoothstep(.76, .88, fract(roomX * .66)));
  float floorLit = smoothstep(.1, .5, y) * .55 + .45;
  glow = inside * on * (floorLit * .7 + strip * 1.2);
  // reflection of the sky in the pane
  vec3 r = reflect(ray, n);
  vec3 refl = mix(skyLo, skyHi, smoothstep(-.2, .6, r.y));
  float fresnel = .35 + .48 * pow(1. - abs(dot(n, ray)), 2.);
  vec3 frame;
  float pane;
  if (glass > .5) {
    // curtain wall: thin mullions, a spandrel band at each floor
    vec2 edge = min(uvp, 1. - uvp) * panel;
    pane = smoothstep(.008, .014, edge.x) * smoothstep(.012, .02, edge.y) * step(.2, uvp.y);
    frame = vec3(.16, .18, .19);
  } else {
    // punched windows in a concrete or stone face
    vec2 c = abs(uvp - vec2(.5, .55));
    pane = (1. - smoothstep(.27, .3, c.x)) * (1. - smoothstep(.26, .29, c.y));
    frame = mix(vec3(.32, .31, .3), vec3(.42, .38, .33), fcRnd(vec2(seed * 71., 3.))) * (.85 + .15 * fcRnd(cell));
  }
  isGlass = pane;
  glow *= pane;
  vec3 dark = vec3(.035, .045, .055);
  vec3 col = mix(dark, refl, fresnel * .7);
  return mix(frame, col, pane);
}
`;
