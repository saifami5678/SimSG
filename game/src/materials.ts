/** The few materials that draw the whole city. */
import { AddEquation, Color, CustomBlending, type DataTexture, DoubleSide, MeshBasicMaterial, MeshLambertMaterial, ShaderMaterial, Vector3, Vector4, type WebGLProgramParametersWithUniforms, OneFactor, ZeroFactor } from 'three';
import { HOUSES } from './look';

export const SKY = new Color(0xb9d3e0);
export const HAZE = new Color(0xcfdde0);
export const SUN = new Vector3(-0.45, 0.8, 0.4).normalize();

/** Things that change with the hour and the weather. The map viewer leaves them at a dry noon. */
export const mood = { uNight: { value: 0 }, uHour: { value: 12 }, uWet: { value: 0 }, uAir: { value: new Color(0xb9d3e0) }, uGrain: { value: 0 }, uTime: { value: 0 }, uWind: { value: 0 }, /** Light of the sun and of the sky, for things that work out their own light. */ uSunC: { value: new Color(0.5, 0.5, 0.5) }, uSkyC: { value: new Color(0.62, 0.62, 0.62) }, uSunAt: { value: SUN.clone() }, uFogM: { value: 60000 },
  /** Where platform doors stand open: x, height, z, half width. */ uGate: { value: Array.from({ length: 24 }, () => new Vector4()) }, uGates: { value: 0 },
  /** Where the player is, on foot or in a car: gates open for them. */ uYou: { value: new Vector3(1e6, 0, 1e6) },
  /** Light of the lamps indoors. */ uRoom: { value: 0.12 },
  /** Where the land is cut away under open buildings: a small picture, and its corner x and z, its size, and whether it is used. */ uPit: { value: null as DataTexture | null }, uPitAt: { value: new Vector4(0, 0, 1, 0) } };

/** Fine grain close to the eye, and wet floors that mirror the sky. */
export function real(m: MeshLambertMaterial, water = false, land = false): MeshLambertMaterial {
  m.onBeforeCompile = (s: WebGLProgramParametersWithUniforms) => {
    Object.assign(s.uniforms, mood);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSpot;').replace('#include <project_vertex>', `#include <project_vertex>
{ vec4 w = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  w = instanceMatrix * w;
#endif
  vSpot = (modelMatrix * w).xyz; }`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vSpot; uniform float uWet; uniform vec3 uAir; uniform float uGrain; uniform float uTime; uniform float uNight; uniform vec4 uGate[24]; uniform int uGates; uniform vec3 uSunAt; uniform vec3 uSunC;${land ? '\nuniform sampler2D uPit; uniform vec4 uPitAt;' : ''}
float chance(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float soft(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(chance(i), chance(i + vec2(1.0, 0.0)), f.x), mix(chance(i + vec2(0.0, 1.0)), chance(i + vec2(1.0, 1.0)), f.x), f.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
${land ? `if (uPitAt.w > 0.5) {
  vec2 q = (vSpot.xz - uPitAt.xy) / uPitAt.z;
  if (q.x > 0.0 && q.y > 0.0 && q.x < 1.0 && q.y < 1.0 && texture2D(uPit, q).r > 0.5) discard;
}` : ''}
for (int i = 0; i < uGates; i++) {
  vec3 d = vSpot - uGate[i].xyz;
  if (d.y > 0.03 && d.y < 2.6 && dot(d.xz, d.xz) < uGate[i].w * uGate[i].w) discard;
}
if (uGrain > 0.0) {
  float eye = length(vViewPosition);
  vec2 at = vSpot.xz + vSpot.y * vec2(0.71, 0.37);
  float g = (soft(at * 0.35) - 0.5) * 0.16;
  if (eye < 45.0) g += (soft(at * 9.0) * 0.6 + chance(floor(at * 55.0)) * 0.4 - 0.5) * 0.2 * (1.0 - eye / 45.0);
  diffuseColor.rgb *= 1.0 + g * uGrain;
}`)
      .replace('#include <opaque_fragment>', `${water ? `{
  // small waves near the eye, that melt into broad gusts far away
  float away = length(vViewPosition);
  vec2 q = vSpot.xz;
  float near = 1.0 - smoothstep(40.0, 260.0, away), mid = 1.0 - smoothstep(300.0, 1600.0, away);
  float w = (soft(mat2(0.8, 0.6, -0.6, 0.8) * q * 0.9 + uTime * vec2(0.5, 0.35)) + soft(mat2(0.6, -0.8, 0.8, 0.6) * q * 1.7 - uTime * vec2(0.6, 0.25)) - 1.0) * near
    + (soft(mat2(0.96, 0.28, -0.28, 0.96) * q * 0.13 + uTime * 0.12) - 0.5) * 0.7 * mid;
  float u = (soft(mat2(0.28, 0.96, -0.96, 0.28) * q * 1.1 - uTime * vec2(0.4, 0.5)) - 0.5) * 1.5 * near + (soft(mat2(0.71, -0.71, 0.71, 0.71) * q * 0.15 - uTime * 0.1) - 0.5) * 0.7 * mid;
  float gust = soft(mat2(0.94, 0.34, -0.34, 0.94) * q * 0.0065 + uTime * 0.01) + 0.5 * soft(q * 0.019) - 0.75;
  vec3 v = normalize(vViewPosition);
  vec3 up = normalize((viewMatrix * vec4(0.09 * w, 1.0, 0.09 * u, 0.0)).xyz);
  float f = pow(1.0 - clamp(dot(v, up), 0.0, 1.0), 4.0);
  if (uGrain > 0.0) {
    outgoingLight = mix(outgoingLight * (0.6 + 0.16 * w + 0.12 * gust), uAir, clamp(0.12 + (0.72 + 0.16 * gust) * f, 0.0, 1.0));
    vec3 sun = normalize((viewMatrix * vec4(uSunAt, 0.0)).xyz);
    vec3 bent = normalize((viewMatrix * vec4(0.42 * w, 1.0, 0.42 * u, 0.0)).xyz);
    outgoingLight += uSunC * pow(clamp(dot(reflect(-v, bent), sun), 0.0, 1.0), 90.0) * (0.5 + 0.5 * mid);
  }
}` : `if (uWet > 0.01) {
  vec3 up = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
  float level = smoothstep(0.9, 0.99, dot(normal, up));
  float pool = smoothstep(0.52, 0.62, soft(vSpot.xz * 0.22)) * 0.75 + 0.25;
  float f = 0.06 + 0.7 * pow(1.0 - clamp(dot(normalize(vViewPosition), up), 0.0, 1.0), 3.0);
  outgoingLight = mix(outgoingLight * (1.0 - 0.32 * uWet * level), uAir, uWet * level * pool * f);
}`}
#include <opaque_fragment>`);
  };
  return m;
}
export const solid = real(new MeshLambertMaterial({ vertexColors: true }));
export const under = real(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }));
export const waterMaterial = real(new MeshLambertMaterial({ color: 0x7fb0bd }), true);

export const ground = (map: DataTexture): MeshLambertMaterial => real(new MeshLambertMaterial({ map }), false, true);

/** Paint on the road. Dashes are cut out in the shader: extra = metres along the line, dash, dash + gap. */
export const paint = new MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6, side: DoubleSide });
paint.onBeforeCompile = (s) => {
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 extra;\nvarying vec3 vDash;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvDash = extra.xyz;');
  s.fragmentShader = s.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vDash;')
    .replace('#include <color_fragment>', '#include <color_fragment>\nif (vDash.z > vDash.y + 0.001 && mod(vDash.x, vDash.z) > vDash.y) discard;');
};

/** Railings, wire fences, bars and gates. extra = metres along, metres above the foot, what it is (RAIL in build.ts) + luck, whole length. Gates slide away and booms go up when the player comes near. */
export const rails = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide, alphaToCoverage: true, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: ZeroFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor });
rails.onBeforeCompile = (s: WebGLProgramParametersWithUniforms) => {
  s.uniforms.uYou = mood.uYou;
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 extra;\nuniform vec3 uYou;\nvarying vec4 vBar;')
    .replace('#include <begin_vertex>', `#include <begin_vertex>
vBar = extra;
float what = floor(extra.z);
if (what > 2.5 && what < 4.5) {
  vec3 way = normalize(vec3(-normal.z, 0.0, normal.x)); // along the gate
  vec3 foot = (modelMatrix * vec4(position - way * extra.x, 1.0)).xyz;
  vec3 middle = foot + way * extra.w * 0.5;
  float near = 1.0 - smoothstep(extra.w * 0.5 + 1.6, extra.w * 0.5 + (what > 3.5 ? 7.0 : 3.4), distance(middle.xz, uYou.xz) + abs(middle.y - uYou.y) * 0.8);
  if (what < 3.5) transformed += way * near * (extra.w - 0.25);
  else {
    float a = near * 1.4, up = extra.y - 0.9;
    transformed += way * (extra.x * (cos(a) - 1.0) - up * sin(a)) + vec3(0.0, extra.x * sin(a) + up * (cos(a) - 1.0), 0.0);
  }
}`);
  s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec4 vBar;
/** How much of a pixel is covered by bars of this width that come every \`step\` metres. */
float comb(float at, float every, float wide, float px) {
  float d = abs(fract(at / every + 0.5) - 0.5) * every;
  float sharp = 1.0 - smoothstep(wide * 0.5 - px * 0.5, wide * 0.5 + px * 0.5, d);
  return mix(sharp, wide / every, smoothstep(every * 0.35, every * 0.8, px));
}
float beam(float at, float mid, float half_, float px) { return clamp((half_ + px * 0.5 - abs(at - mid)) / max(px, 0.001), 0.0, 1.0) * min(1.0, half_ * 2.0 / px + 0.15); }`)
    .replace('#include <color_fragment>', `#include <color_fragment>
{
  float what = floor(vBar.z), luck = fract(vBar.z);
  float px = max(fwidth(vBar.x), fwidth(vBar.y)), run = vBar.x, h = vBar.y;
  float cover = 0.0;
  if (what < 0.5) cover = max(max(beam(h, 0.99, 0.03, px), beam(h, 0.55, 0.02, px)), max(beam(h, 0.18, 0.02, px), comb(run, 2.4, 0.06, px)));
  else if (what < 1.5) cover = max(max(beam(h, 2.26, 0.03, px), beam(h, 0.05, 0.03, px)), max(comb(run + h, 0.09, 0.011, px), comb(run - h, 0.09, 0.011, px)));
  else if (what < 3.5) {
    float top = what > 2.5 ? 1.66 : luck < 0.3 || h > 1.75 ? 1.9 : 1.56;
    float low = what > 2.5 ? 0.12 : h < 0.5 ? 0.32 : 0.66;
    float every = luck < 0.6 ? 0.13 : 0.19;
    cover = max(max(beam(h, top, 0.03, px), beam(h, low, 0.03, px)), luck > 0.8 && what > 2.5 ? comb(h, 0.17, 0.12, px) : comb(run, every, 0.03, px));
    if (what > 2.5) cover = max(cover, max(1.0 - smoothstep(0.05, 0.05 + px, min(run, vBar.w - run)), 1.0 - smoothstep(0.02, 0.02 + px, abs(run - vBar.w * 0.5))));
  } else if (what < 4.5) {
    cover = 1.0;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.6, 0.06, 0.04), step(0.5, fract(run / 0.9)));
  } else if (what < 5.5) cover = max(comb(run, 0.12, 0.008, px), comb(h, 0.12, 0.008, px)) + 0.06;
  else cover = max(clamp((h - 0.42) / max(px, 0.02), 0.0, 1.0), comb(run, 4.0, 0.12, px));
  if (what > 5.5 && h > 0.42) diffuseColor.rgb *= 0.8 + 0.3 * abs(sin((h - 0.42) * 17.0));
  if (cover < 0.02) discard;
  diffuseColor.a = cover;
}`);
};

/** Walls with windows. The pattern comes from the style of the building, so no pictures are needed. */
export const houses = new MeshLambertMaterial({ vertexColors: true });
const pattern = { value: HOUSES.map((h) => new Vector4(...h.window)) };
const extras = { value: HOUSES.map((h) => new Vector3(h.glass, h.open, 0)) };
houses.onBeforeCompile = (s: WebGLProgramParametersWithUniforms) => {
  s.uniforms.uPattern = pattern;
  s.uniforms.uExtras = extras;
  s.uniforms.uNight = mood.uNight;
  s.uniforms.uHour = mood.uHour;
  s.uniforms.uAir = mood.uAir;
  s.uniforms.uGrain = mood.uGrain;
  s.vertexShader = s.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec4 extra;\nvarying vec4 vWall;\nvarying float vFar;')
    .replace('#include <project_vertex>', '#include <project_vertex>\nvWall = extra;\nvFar = -mvPosition.z;');
  s.fragmentShader = s.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
varying vec4 vWall;
varying float vFar;
uniform vec4 uPattern[${HOUSES.length}];
uniform vec3 uExtras[${HOUSES.length}];
uniform float uNight; uniform float uHour; uniform vec3 uAir; uniform float uGrain;
float vLit; float vTone = 0.0;
float dice(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }`,
    )
    .replace(
      '#include <color_fragment>',
      /* glsl */ `#include <color_fragment>
vLit = 0.0;
if (vWall.z < 0.0 && vWall.z > -1.5 && vWall.w > 0.5 && uGrain > 0.0) {
  // roofs: rows of clay tiles, or sheets of metal, with weather on them
  bool clay = vWall.w < 1.5;
  float close = 1.0 - smoothstep(18.0, 130.0, vFar);
  float down = vWall.y / (clay ? 0.34 : 2.6), across = vWall.x / (clay ? 0.25 : 0.62);
  float one = dice(vec2(floor(across), floor(down)));
  float edge = clay ? 0.34 * smoothstep(0.62, 1.0, fract(down)) + 0.16 * abs(fract(across) - 0.5) : 0.3 * step(0.93, fract(across));
  float old = dice(floor(vWall.xy / vec2(1.7, 2.9))) * 0.6 + dice(floor(vWall.xy / vec2(0.6, 5.0))) * 0.4;
  diffuseColor.rgb *= 1.04 - close * (edge + (clay ? 0.16 : 0.03) * one) - (1.0 - smoothstep(60.0, 420.0, vFar)) * 0.14 * old;
}
if (vWall.z >= 0.0 && vWall.y > 0.0) {
  int k = int(vWall.z);
  float luck = floor(fract(vWall.z) * 64.0 + 0.5) / 64.0; // rounded, so that it is the same all over the wall
  vec4 w = uPattern[k];
  vec3 more = uExtras[k];
  float h = vWall.y - more.y;
  vec3 wall = diffuseColor.rgb;
  if (h < 0.0) {
    // the open ground floor of an HDB block: dark, with columns
    float post = step(0.82, fract(vWall.x / 5.0));
    diffuseColor.rgb = mix(wall * 0.42, wall * 0.92, post);
    vLit = uNight * (1.0 - post) * 0.5; // the void deck is lit all night
  } else if (w.z > 0.0 && vWall.w - vWall.y > 0.7) {
    vec2 cell = vec2(vWall.x / w.y, h / w.x);
    vec2 f = fract(cell);
    vec2 soft = clamp(vec2(vFar) * vec2(0.0011 / w.y, 0.0011 / w.x), 0.0, 0.5);
    vec2 a = smoothstep(vec2(0.5) - 0.5 * w.zw - soft, vec2(0.5) - 0.5 * w.zw + soft, f) * (1.0 - smoothstep(vec2(0.5) + 0.5 * w.zw - soft, vec2(0.5) + 0.5 * w.zw + soft, f));
    float pane = a.x * a.y;
    float some = dice(floor(cell) + luck * 97.0);
    vec3 glass = mix(vec3(0.17, 0.22, 0.25), vec3(0.42, 0.55, 0.62), more.x * 0.7 + 0.3 * some);
    // from far away the windows melt into one even tone
    float detail = 1.0 - smoothstep(700.0, 1800.0, vFar);
    float close = 1.0 - smoothstep(60.0, 220.0, vFar);
    float bars = 1.0, frame = 0.0, cloth = 0.0, up = 0.5;
    if (close > 0.0 && uGrain > 0.0) {
      // where the window sits in the wall: a frame, a shadow under the upper edge, curtains, a sill and rain streaks
      vec2 in01 = (f - (vec2(0.5) - 0.5 * w.zw)) / w.zw;
      vec2 metre = w.zw * vec2(w.y, w.x);
      up = in01.y;
      vec2 edge = min(in01, 1.0 - in01) * metre;
      frame = 1.0 - step(0.055, min(edge.x, edge.y));
      bars = step(abs(fract(in01.x * max(1.0, floor(metre.x / 0.9 + 0.5))) - 0.5) * (metre.x / max(1.0, floor(metre.x / 0.9 + 0.5))), 0.5 * metre.x / max(1.0, floor(metre.x / 0.9 + 0.5)) - 0.028);
      float shade = 1.0 - 0.5 * smoothstep(0.28, 0.0, (1.0 - in01.y) * metre.y);
      float drape = dice(floor(cell) + luck * 13.0);
      cloth = more.x < 0.3 ? step(in01.x, 0.16 + drape * 0.34) + step(1.0 - 0.16 - drape * 0.3, in01.x) : 0.0;
      vec3 fabric = mix(vec3(0.72, 0.68, 0.6), vec3(0.5, 0.56, 0.58), step(0.5, dice(floor(cell) + 4.0))) * (0.88 + 0.12 * sin(in01.x * metre.x * 26.0) * (1.0 - smoothstep(10.0, 40.0, vFar)));
      vec3 room = mix(glass, fabric, clamp(cloth, 0.0, 1.0) * 0.75) * shade;
      room = mix(room, uAir * 0.75, 0.16 + 0.12 * in01.y);
      room = mix(vec3(0.62, 0.64, 0.64) * shade, room, bars);
      glass = mix(glass, mix(room, vec3(0.7, 0.71, 0.7), frame), close);
      // under and beside the window
      vec2 out01 = vec2(abs(f.x - 0.5) * w.y - 0.5 * metre.x, (0.5 - 0.5 * w.w - f.y) * w.x);
      float sill = step(0.0, out01.y) * step(out01.y, 0.09) * step(out01.x, 0.08);
      float under = step(0.09, out01.y) * step(out01.x, 0.05) * smoothstep(0.5, 0.09, out01.y) * 0.16;
      wall = mix(wall, wall * mix(1.0, 1.14, sill) * (1.0 - under), close);
      float streak = dice(vec2(floor(vWall.x * 3.1), luck * 50.0)) * dice(vec2(floor(vWall.x * 9.7), 3.0));
      wall *= 1.0 - close * 0.13 * streak * (1.0 - f.y);
      if (k < 2) {
        // air-conditioner boxes and laundry poles, as on every HDB block
        vec2 unit = vec2((f.x - 0.5) * w.y - 0.5 * metre.x - 0.42, f.y * w.x - 0.42);
        float has = step(0.42, dice(floor(cell) + luck * 71.0));
        if (has > 0.5 && abs(unit.x) < 0.3 && abs(unit.y) < 0.24) {
          float fan = length(unit * vec2(1.0, 1.15) - vec2(-0.05, 0.0));
          wall = mix(wall, mix(vec3(0.82), vec3(0.34), step(fan, 0.17) * (0.65 + 0.35 * step(0.5, fract(fan * 26.0)))), close);
        }
      }
    }
    diffuseColor.rgb = mix(wall, glass, mix(w.z * w.w * 0.8, pane * mix(0.75 + 0.25 * some, 1.0, close), detail));
    if (uNight > 0.0) {
      // people are home in the evening and asleep at night; offices empty out after seven
      float home = uHour > 17.0 ? 1.0 - smoothstep(21.5, 24.0, uHour) * 0.85 : uHour < 5.5 ? 0.08 : 0.08 + smoothstep(5.3, 6.6, uHour) * 0.4;
      float work = uHour > 12.0 ? 1.0 - smoothstep(18.5, 22.5, uHour) * 0.75 : 0.2;
      float share = k == 5 || k == 10 ? work * 0.7 : k == 6 || k == 11 ? (uHour > 9.0 && uHour < 22.5 ? 0.85 : 0.25) : k == 7 || k == 8 || k == 12 ? 0.15 : home * 0.62;
      float on = step(1.0 - share, dice(floor(cell) + luck * 31.0 + 7.0));
      vTone = dice(floor(cell * vec2(0.5, 1.0)) + luck * 9.0);
      vLit = uNight * mix(share * w.z * w.w * 0.5, pane * on * (0.28 + 0.4 * some * some) * mix(1.0, mix(0.12, 1.0, bars) * (1.0 - frame) * (0.72 + 0.5 * up) * (1.0 - 0.45 * clamp(cloth, 0.0, 1.0)), close), detail);
    } else if (more.x > 0.3) {
      // glass towers mirror the sky
      diffuseColor.rgb = mix(diffuseColor.rgb, uAir, pane * more.x * 0.35 * smoothstep(0.0, 60.0, vWall.y));
    }
    if (k < 2) {
      // a band at every floor, and one painted stripe up the block
      float band = step(0.9, f.y);
      diffuseColor.rgb = mix(diffuseColor.rgb, wall * 1.06, band * detail);
      vec3 stripe = luck < 0.25 ? vec3(0.72, 0.36, 0.26) : luck < 0.5 ? vec3(0.27, 0.45, 0.5) : luck < 0.75 ? vec3(0.76, 0.6, 0.3) : vec3(0.42, 0.52, 0.36);
      float on = step(0.86, fract(vWall.x / 23.0 + luck * 3.0));
      diffuseColor.rgb = mix(diffuseColor.rgb, stripe, on * (1.0 - pane * detail) * 0.75);
    }
  }
}`,
    )
    .replace('#include <emissivemap_fragment>', `if (vWall.z < -2.0) totalEmissiveRadiance += diffuseColor.rgb * (0.08 + 0.3 * uNight) * vec3(1.0, 0.94, 0.82);
else totalEmissiveRadiance += vLit * mix(vec3(1.0, 0.72, 0.38), vec3(0.85, 0.92, 1.0), step(0.6, vTone) * 0.7);`);
};

export const sky = new ShaderMaterial({
  depthWrite: false,
  depthTest: false,
  uniforms: { uTop: { value: new Color(0x6fa3c7) }, uLow: { value: HAZE }, uSun: { value: SUN }, uCloud: { value: 0 }, uNight: mood.uNight, uTime: mood.uTime, uGlow: { value: 1 }, uCloudC: { value: new Color(0xffffff) } },
  vertexShader: 'varying vec3 vDir; void main() { vDir = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = p.xyww; }',
  fragmentShader: `uniform vec3 uTop; uniform vec3 uLow; uniform vec3 uSun; uniform float uCloud; uniform float uNight; uniform float uTime; uniform float uGlow; uniform vec3 uCloudC; varying vec3 vDir;
float chance(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float soft(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(chance(i), chance(i + vec2(1.0, 0.0)), f.x), mix(chance(i + vec2(0.0, 1.0)), chance(i + vec2(1.0, 1.0)), f.x), f.y); }
void main() {
  vec3 d = normalize(vDir);
  vec3 c = mix(uLow, uTop, pow(clamp(d.y, 0.0, 1.0), 0.55));
  float s = max(dot(d, uSun), 0.0);
  c += vec3(1.0, 0.9, 0.7) * (pow(s, 900.0) * 1.5 + pow(s, 12.0) * 0.12) * uGlow;
  if (uNight > 0.2 && d.y > 0.02) {
    vec2 q = floor(d.xz / (d.y + 0.3) * 160.0);
    c += step(0.9985, chance(q)) * (uNight - 0.2) * chance(q + 3.0) * 0.9;
  }
  if (uCloud > 0.0 && d.y > 0.01) {
    vec2 q = d.xz / (d.y + 0.12) * 1.6 + uTime * 0.004;
    float n = soft(q) * 0.5 + soft(q * 2.3 + 5.0) * 0.28 + soft(q * 5.1) * 0.15 + soft(q * 11.0) * 0.07;
    float k = smoothstep(0.95 - uCloud * 0.85, 1.15 - uCloud * 0.6, n + 0.12);
    vec3 white = uCloudC * (0.72 + 0.4 * smoothstep(0.35, 0.75, n) + 0.25 * pow(s, 6.0) * uGlow);
    c = mix(c, white, k * smoothstep(0.01, 0.16, d.y));
  }
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`,
});

export const flat = new MeshBasicMaterial({ vertexColors: true });
