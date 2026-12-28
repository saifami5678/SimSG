/** The few materials that draw the whole city. */
import { AddEquation, Color, CustomBlending, type DataTexture, DoubleSide, MeshBasicMaterial, MeshLambertMaterial, ShaderMaterial, Vector3, Vector4, type WebGLProgramParametersWithUniforms, OneFactor, ZeroFactor } from 'three';
import { ASPHALT, HOUSES } from './look';

export const SKY = new Color(0xb9d3e0);
export const HAZE = new Color(0xcfdde0);
export const SUN = new Vector3(-0.45, 0.8, 0.4).normalize();

/** Things that change with the hour and the weather. The map viewer leaves them at a dry noon. */
export const mood = { uNight: { value: 0 }, uHour: { value: 12 }, uWet: { value: 0 }, uAir: { value: new Color(0xb9d3e0) }, uGrain: { value: 0 }, uTime: { value: 0 }, uWind: { value: 0 }, /** Light of the sun and of the sky, for things that work out their own light. */ uSunC: { value: new Color(0.5, 0.5, 0.5) }, uSkyC: { value: new Color(0.62, 0.62, 0.62) }, uSunAt: { value: SUN.clone() }, uFogM: { value: 60000 },
  /** The sky as a window sees it: overhead and at the horizon. */ uTopC: { value: new Color(0x6fa3c7) }, uLowC: { value: new Color(0xcfdde0) }, /** Haze has the colour of the sun when one looks towards it. */ uWarm: { value: new Color(1, 1, 1) },
  /** Light of the street lamps: a picture of the land around the player (how bright, and how high the ground is), its corner x and z, its size, and the height that its middle grey stands for. */
  uLamps: { value: null as DataTexture | null }, uLampAt: { value: new Vector4(0, 0, 1, 0) }, uLampC: { value: new Color(1.0, 0.8, 0.55) },
  /** 1: rooms behind the windows are drawn too. For computers that can do it. */ uRich: { value: 0 },
  /** Where platform doors stand open: x, height, z, half width. */ uGate: { value: Array.from({ length: 24 }, () => new Vector4()) }, uGates: { value: 0 },
  /** Where the player is, on foot or in a car: gates open for them. */ uYou: { value: new Vector3(1e6, 0, 1e6) },
  /** The room at an airport gate that the player stands in: walls and beams of the real building are not drawn inside it. */ uBoxA: { value: new Vector3(1, 1, 1) }, uBoxB: { value: new Vector3(0, 0, 0) },
  /** Light of the lamps indoors. */ uRoom: { value: 0.12 },
  /** Where the land is cut away under open buildings: a small picture, and its corner x and z, its size, and whether it is used. */ uPit: { value: null as DataTexture | null }, uPitAt: { value: new Vector4(0, 0, 1, 0) } };

const glsl = (c: number): string => {
  const v = new Color(c);
  return `vec3(${v.r.toFixed(4)}, ${v.g.toFixed(4)}, ${v.b.toFixed(4)})`;
};
/** The same colour as a painted corner of a mesh has: those are not converted. */
const plain = (c: number): string => `vec3(${((c >> 16) / 255).toFixed(4)}, ${(((c >> 8) & 255) / 255).toFixed(4)}, ${((c & 255) / 255).toFixed(4)})`;
/** Asphalt and pavements, close to the eye and far away. */
const STREET_GLSL = `
/** Lines between stones: 1 on a line. s = size of a stone, half of every second row is moved along. */
float joints(vec2 q, vec2 s, float shift, float wide, float px) {
  float row = floor(q.y / s.y);
  vec2 f = vec2(q.x / s.x + shift * row, q.y / s.y);
  vec2 d = (0.5 - abs(fract(f) - 0.5)) * s;
  return (1.0 - smoothstep(wide, wide + max(px, 0.004), min(d.x, d.y))) * min(1.0, wide * 2.0 / max(px, 0.0001));
}
vec2 stone(vec2 q, vec2 s, float shift) { float row = floor(q.y / s.y); return vec2(floor(q.x / s.x + shift * row), row); }
vec3 asphalt(vec3 c, vec2 q, float eye) {
  float near = 1.0 - smoothstep(6.0, 34.0, eye), mid = 1.0 - smoothstep(60.0, 260.0, eye);
  vec2 r = mat2(0.94, 0.34, -0.34, 0.94) * q;
  float old = soft(r * 0.06) * 0.6 + soft(r * 0.21) * 0.4 - 0.5;
  // places that were dug up and closed again
  vec2 cell = floor(r / vec2(17.0, 6.5));
  vec2 at = r - (cell + 0.2 + 0.4 * vec2(chance(cell + 3.0), chance(cell + 8.0))) * vec2(17.0, 6.5);
  float patch_ = step(0.86, chance(cell)) * step(abs(at.x), 1.0 + 3.0 * chance(cell + 1.0)) * step(abs(at.y), 0.5 + chance(cell + 2.0));
  c *= 1.0 + 0.2 * old * mid - 0.14 * patch_ * mid;
  // small stones in the tar, and a few fine cracks
  if (near > 0.0) {
    float grit = chance(floor(q * 70.0)) * 0.6 + chance(floor(q * 31.0)) * 0.4;
    c *= 1.0 + (grit - 0.5) * 0.34 * near;
    float crack = abs(soft(r * 0.9 + 4.0 * soft(r * 0.35)) - 0.5);
    c *= 1.0 - 0.28 * near * (1.0 - smoothstep(0.0, 0.012, crack)) * step(0.62, soft(r * 0.08 + 9.0));
  }
  return c;
}
/** What a pavement is made of depends on the part of town: 0 plain, 1 housing estate, 2 offices, 3 shopping street, 4 old town, 5 park, 6 factories, 7 villas. */
vec3 pavement(int area, vec2 q, float eye) {
  float px = max(fwidth(q.x), fwidth(q.y));
  float near = 1.0 - smoothstep(8.0, 60.0, eye);
  vec3 c = ${glsl(0xbdb7aa)};
  float line = 0.0, tone = 0.0;
  if (area == 2) { c = ${glsl(0xb0aea6)}; line = joints(q, vec2(0.6, 0.3), 0.5, 0.004, px); tone = chance(stone(q, vec2(0.6, 0.3), 0.5)) - 0.5; tone += (step(0.86, chance(stone(q, vec2(0.6, 0.3), 0.5) + 7.0))) * -0.6; }
  else if (area == 3) { c = ${glsl(0xc9c2b4)}; line = joints(q, vec2(0.6), 0.0, 0.004, px); tone = chance(stone(q, vec2(0.6), 0.0)) - 0.5;
    vec2 band = abs(fract(q / 6.0) - 0.5) * 6.0; c = mix(c, ${glsl(0x99928a)}, step(2.7, max(band.x, band.y)) * (1.0 - smoothstep(0.05, 0.3, px))); }
  else if (area == 4) { c = ${glsl(0xb98870)}; vec2 r = mat2(0.7071, 0.7071, -0.7071, 0.7071) * q; line = joints(r, vec2(0.21, 0.105), 0.5, 0.005, px); tone = (chance(stone(r, vec2(0.21, 0.105), 0.5)) - 0.5) * 1.8; }
  else if (area == 5) { c = ${glsl(0xb3a893)}; tone = (soft(q * 14.0) - 0.5) * 0.8; }
  else if (area == 6) { c = ${glsl(0xa9a7a0)}; line = joints(q, vec2(3.0), 0.0, 0.008, px); tone = (soft(q * 0.5) - 0.5) * 1.6; }
  else if (area == 8) { c = ${glsl(0xb9b8b1)}; line = joints(q, vec2(7.5), 0.0, 0.03, px); tone = (chance(stone(q, vec2(7.5), 0.0)) - 0.5) * 0.7 + (soft(q * 0.6) - 0.5) * 0.8; c *= 1.0 - 0.22 * smoothstep(0.62, 0.8, soft(q * 0.11 + 3.0)); near = 1.0 - smoothstep(60.0, 420.0, eye); }
  else { line = joints(q, area == 1 ? vec2(1.5) : vec2(1.2, 0.9), 0.0, 0.007, px); tone = (soft(q * 0.8) - 0.5) * 1.1; if (area == 1) { float broom = sin(q.x * 190.0) * (1.0 - smoothstep(4.0, 12.0, eye)); tone += broom * 0.25; c = ${glsl(0xb7b2a7)}; } }
  c *= 1.0 + tone * 0.2 * near;
  c *= 1.0 - 0.45 * line * near;
  // old chewing gum, leaves and rain marks
  c *= 1.0 - 0.1 * near * step(0.965, chance(floor(q * 4.3))) * step(length(fract(q * 4.3) - 0.5), 0.2);
  return c * (0.94 + 0.12 * soft(q * 0.17));
}`;

/** Light of the street lamps on anything outdoors, and haze that glows towards the sun. Call it last, on any lit material. `place` is the position in the world. */
export function outdoor(s: WebGLProgramParametersWithUniforms, place = 'modelMatrix * vec4(transformed, 1.0)'): void {
  // names of its own, so that they never meet those of the material
  Object.assign(s.uniforms, { uLamps: mood.uLamps, uLampAt: mood.uLampAt, uLampC: mood.uLampC, uDark: mood.uNight, uSunny: mood.uSunAt, uWarm: mood.uWarm });
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vOut;').replace('#include <fog_vertex>', `#include <fog_vertex>
{ vec4 o = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  o = instanceMatrix * o;
#endif
  vOut = (${place.replace('vec4(transformed, 1.0)', 'o')}).xyz; }`);
  s.fragmentShader = s.fragmentShader
    .replace('#include <common>', `#include <common>
varying vec3 vOut; uniform sampler2D uLamps; uniform vec4 uLampAt; uniform vec3 uLampC; uniform vec3 uWarm; uniform float uDark; uniform vec3 uSunny;
vec3 lampLight(vec3 at, float level) {
  vec2 q = (at.xz - uLampAt.xy) / uLampAt.z;
  if (uDark < 0.02 || q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) return vec3(0.0);
  vec4 l = texture2D(uLamps, q);
  float h = at.y - (uLampAt.w + (l.g - 0.5) * 128.0);
  return uLampC * uDark * l.r * 1.9 * smoothstep(-2.5, -0.5, h) * (h < 7.5 ? 1.0 : exp((7.5 - h) * 0.6)) * (0.6 + 0.4 * level);
}`)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += diffuseColor.rgb * lampLight(vOut, dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz)));`)
    .replace('#include <fog_fragment>', `#ifdef USE_FOG
{
  float thick = smoothstep(fogNear, fogFar, vFogDepth);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor * mix(vec3(1.0), uWarm, pow(max(dot(normalize(vOut - cameraPosition), uSunny), 0.0), 6.0)), thick);
}
#endif`);
}

/** What a pane of glass mirrors: sky, clouds, sun, the town around it and the street. */
export const MIRROR_GLSL = `
uniform vec3 uTopC; uniform vec3 uLowC; uniform vec3 uSunAt; uniform vec3 uSunC; uniform vec3 uSkyC;
float mLuck(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float mSoft(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(mLuck(i), mLuck(i + vec2(1.0, 0.0)), f.x), mix(mLuck(i + vec2(0.0, 1.0)), mLuck(i + vec2(1.0, 1.0)), f.x), f.y); }
vec3 mirrored(vec3 d, float blur) {
  float up = d.y;
  vec3 c = mix(uLowC, uTopC, pow(clamp(up, 0.0, 1.0), 0.55));
  if (up > 0.0) {
    vec2 q = d.xz / (up + 0.2) * 1.5;
    c = mix(c, mix(uLowC, vec3(1.0) * dot(uLowC, vec3(0.4)) * 2.2, 0.6), 0.5 * smoothstep(0.45, 0.78, mSoft(q) * 0.62 + mSoft(q * 2.6) * 0.38));
  }
  // roofs and towers along the horizon, in two rows
  float a = atan(d.z, d.x) * 9.0;
  vec2 far_ = vec2(floor(a * 2.3 + 40.0), 1.0), near_ = vec2(floor(a), 2.0);
  float w = 0.012 + blur;
  vec3 dim = uLowC * vec3(0.62, 0.66, 0.7);
  float h = 0.02 + 0.13 * mLuck(far_) * mLuck(far_ + 5.0);
  c = mix(dim * (0.9 + 0.2 * mLuck(far_ + 9.0)), c, smoothstep(h - w, h + w, up));
  h = 0.05 + 0.2 * mLuck(near_) * mLuck(near_ + 3.0);
  float tower = 1.0 - smoothstep(h - w, h + w, up);
  vec3 wall = uLowC * mix(vec3(0.34, 0.36, 0.38), vec3(0.62, 0.58, 0.52), mLuck(near_ + 7.0)) * (0.88 + 0.12 * step(0.5, fract(up * 70.0)) * step(blur, 0.02));
  c = mix(c, wall, tower);
  // trees and the street
  float leaf = 0.02 + 0.035 * mSoft(vec2(a * 4.0, 1.0));
  c = mix(c, uLowC * vec3(0.27, 0.32, 0.23), 1.0 - smoothstep(leaf - w * 1.6, leaf + w * 1.6, up));
  c = mix(c, uLowC * vec3(0.36, 0.36, 0.35), 1.0 - smoothstep(-0.09 - w, -0.05, up));
  c += uSunC * 1.6 * pow(max(dot(d, uSunAt), 0.0), 420.0) * smoothstep(0.0, 0.03, up - h * tower);
  return c;
}`;

/** Reads the picture of roads and paths with soft weights, so that slanting edges are straight. */
const SMOOTH_GLSL = `
vec4 smoothPave(vec2 uv) {
  vec2 size = vec2(textureSize(uPave, 0));
  vec2 st = uv * size - 0.5, f = fract(st), i = st - f + 0.5;
  vec2 a = 1.0 - f, w0 = a * a * a / 6.0, w1 = 2.0 / 3.0 - 0.5 * f * f * (2.0 - f), w3 = f * f * f / 6.0, w2 = 1.0 - w0 - w1 - w3;
  vec2 g0 = w0 + w1, g1 = w2 + w3, h0 = (i - 1.0 + w1 / g0) / size, h1 = (i + 1.0 + w3 / g1) / size;
  return g0.y * (g0.x * texture2DLodEXT(uPave, h0, 0.0) + g1.x * texture2DLodEXT(uPave, vec2(h1.x, h0.y), 0.0)) + g1.y * (g0.x * texture2DLodEXT(uPave, vec2(h0.x, h1.y), 0.0) + g1.x * texture2DLodEXT(uPave, h1, 0.0));
}`.replace(/texture2DLodEXT/g, 'textureLod');
/** Fine grain close to the eye, and wet floors that mirror the sky. */
export function real(m: MeshLambertMaterial, water = false, land: DataTexture | null = null, roads = false): MeshLambertMaterial {
  m.onBeforeCompile = (s: WebGLProgramParametersWithUniforms) => {
    Object.assign(s.uniforms, mood);
    if (land) s.uniforms.uPave = { value: land };
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vSpot;${land ? ' varying vec2 vPave;' : ''}`).replace('#include <project_vertex>', `#include <project_vertex>${land ? '\nvPave = vec2(transformed.x, -transformed.z) / 500.0;' : ''}
{ vec4 w = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  w = instanceMatrix * w;
#endif
  vSpot = (modelMatrix * w).xyz; }`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vSpot; uniform float uWet; uniform vec3 uAir; uniform float uGrain; uniform float uTime; uniform float uNight; uniform vec4 uGate[24]; uniform int uGates; uniform vec3 uSunAt; uniform vec3 uSunC; uniform vec3 uBoxA; uniform vec3 uBoxB;${land ? '\nuniform sampler2D uPit; uniform vec4 uPitAt; uniform sampler2D uPave; varying vec2 vPave;' : ''}
float chance(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float soft(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(chance(i), chance(i + vec2(1.0, 0.0)), f.x), mix(chance(i + vec2(0.0, 1.0)), chance(i + vec2(1.0, 1.0)), f.x), f.y); }${land || roads ? STREET_GLSL : ''}${land ? SMOOTH_GLSL : ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
${land ? `if (uPitAt.w > 0.5) {
  vec2 q = (vSpot.xz - uPitAt.xy) / uPitAt.z;
  if (q.x > 0.0 && q.y > 0.0 && q.x < 1.0 && q.y < 1.0 && texture2D(uPit, q).r > 0.5) discard;
}
float grainy = 1.0;
{
  // roads, footpaths, cycling paths and gravel are a picture on the land, so that nothing can stick through anything
  float eye = length(vViewPosition);
  vec4 pave = texture2D(uPave, vPave, -1.0);
  if (pave.r > 0.985) discard; // the road itself is drawn here
  if (eye < 45.0) pave = smoothPave(vPave);
  vec4 w = clamp(fwidth(pave) * 0.8, 0.03, 0.5);
  vec4 on = smoothstep(vec4(0.5) - w, vec4(0.5) + w, pave);
  int area = int(texelFetch(map, ivec2(clamp(vPave, 0.0, 0.9999) * 201.0), 0).a * 255.0 + 0.5) - 1;
  // grass: tufts, dry places and darker ones
  vec3 c = diffuseColor.rgb;
  float green = smoothstep(0.02, 0.09, c.g - max(c.r, c.b) * 0.96);
  if (green > 0.0) {
    float near = 1.0 - smoothstep(5.0, 40.0, eye), mid = 1.0 - smoothstep(80.0, 500.0, eye);
    float patchy = soft(vSpot.xz * 0.045) * 0.55 + soft(vSpot.xz * 0.19 + 7.0) * 0.45;
    vec3 dry = c * vec3(1.42, 1.16, 0.86);
    vec3 lush = c * vec3(0.72, 0.9, 0.68);
    vec3 g = mix(lush, dry, smoothstep(0.32, 0.72, patchy));
    float blade = chance(floor(vSpot.xz * vec2(46.0, 23.0))) * 0.55 + chance(floor(vSpot.zx * vec2(61.0, 27.0) + 5.0)) * 0.45;
    g *= 1.0 + (blade - 0.5) * 0.75 * near + (soft(vSpot.xz * 2.3) - 0.5) * 0.3 * mid;
    c = mix(c, g, green * mid);
  }
  vec3 gravel = ${glsl(0x8f8778)} * (1.0 + (chance(floor(vSpot.xz * 19.0)) - 0.5) * 0.6 * (1.0 - smoothstep(8.0, 40.0, eye)));
  vec3 cycle = ${glsl(0xb0705f)} * (1.0 + (chance(floor(vSpot.xz * 60.0)) - 0.5) * 0.25 * (1.0 - smoothstep(5.0, 25.0, eye)));
  if (area == 8) {
    // the tar of runways and taxiways, with rubber where the wheels run
    gravel = asphalt(${plain(ASPHALT)}, vSpot.xz, eye) * (0.86 + 0.2 * soft(vSpot.xz * 0.02));
  }
  c = mix(c, gravel, on.a);
  // in offices, shopping streets and the old town, whatever is grey in the picture is paved too
  float tint = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
  float hard = area >= 2 && area <= 4 ? 1.0 - smoothstep(0.3, 0.42, (tint - min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b))) / tint) : 0.0;
  float laid = max(on.g, hard);
  if (laid > 0.0) c = mix(c, pavement(area, vSpot.xz, eye) * mix(clamp(tint * 2.2, 0.55, 1.0), 1.0, on.g), laid);
  c = mix(c, cycle, on.b);
  // a thin darker edge, where soil and small leaves gather
  c *= 1.0 - 0.22 * (1.0 - smoothstep(6.0, 30.0, eye)) * smoothstep(0.2, 0.45, max(pave.g, pave.b)) * (1.0 - max(max(on.g, hard), on.b));
  if (on.r > 0.0) c = mix(c, asphalt(${plain(ASPHALT)}, vSpot.xz, eye), on.r);
  diffuseColor.rgb = c;
  grainy = 0.45;
}` : ''}${roads ? `
float grainy = 1.0;
if (distance(vColor.rgb, ${plain(ASPHALT)}) < 0.012) { diffuseColor.rgb = asphalt(diffuseColor.rgb, vSpot.xz, length(vViewPosition)); grainy = 0.45; }` : ''}
if (all(greaterThan(vSpot, uBoxA)) && all(lessThan(vSpot, uBoxB))) discard;
for (int i = 0; i < uGates; i++) {
  vec3 d = vSpot - uGate[i].xyz;
  if (d.y > 0.03 && d.y < 2.6 && dot(d.xz, d.xz) < uGate[i].w * uGate[i].w) discard;
}
if (uGrain > 0.0) {
  float eye = length(vViewPosition);
  vec2 at = vSpot.xz + vSpot.y * vec2(0.71, 0.37);
  float g = (soft(at * 0.35) - 0.5) * 0.16;
  if (eye < 45.0) g += (soft(at * 9.0) * 0.6 + chance(floor(at * 55.0)) * 0.4 - 0.5) * 0.2 * (1.0 - eye / 45.0);
  diffuseColor.rgb *= 1.0 + g * uGrain${land || roads ? ' * grainy' : ''};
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
    outdoor(s);
  };
  m.customProgramCacheKey = () => `${+water}${+!!land}${+roads}${m.onBeforeCompile.toString()}`;
  return m;
}
export const solid = real(new MeshLambertMaterial({ vertexColors: true }), false, null, true);
export const under = real(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }));
export const waterMaterial = real(new MeshLambertMaterial({ color: 0x7fb0bd }), true);

/** The land of one tile: `map` holds its colours and, in the fourth one, what kind of town this is. `pave` holds how much of it is road, footpath, cycling path and gravel. */
export const ground = (map: DataTexture, pave: DataTexture): MeshLambertMaterial => real(new MeshLambertMaterial({ map }), false, pave);

/** Paint on the road. Dashes are cut out in the shader: extra = metres along the line, dash, dash + gap. */
export const paint = new MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6, side: DoubleSide });
paint.onBeforeCompile = (s) => {
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 extra;\nvarying vec3 vDash;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvDash = extra.xyz;');
  s.fragmentShader = s.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vDash;')
    .replace('#include <color_fragment>', `#include <color_fragment>
if (vDash.z > vDash.y + 0.001 && mod(vDash.x, vDash.z) > vDash.y) discard;
// tyres wear the paint off
diffuseColor.rgb *= 0.86 + 0.14 * fract(sin(dot(floor(gl_FragCoord.xy * 0.5), vec2(12.9898, 78.233))) * 43758.5453) * 0.6;`);
  outdoor(s);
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
  outdoor(s);
};

/** Walls with windows. The pattern comes from the style of the building, so no pictures are needed. Panes mirror the sky and the town, and behind them are rooms. */
export const houses = new MeshLambertMaterial({ vertexColors: true });
const pattern = { value: HOUSES.map((h) => new Vector4(...h.window)) };
const extras = { value: HOUSES.map((h) => new Vector3(h.glass, h.open, 0)) };
houses.onBeforeCompile = (s: WebGLProgramParametersWithUniforms) => {
  s.uniforms.uPattern = pattern;
  s.uniforms.uExtras = extras;
  for (const k of ['uNight', 'uHour', 'uAir', 'uGrain', 'uTopC', 'uLowC', 'uSunAt', 'uSunC', 'uSkyC', 'uRich', 'uBoxA', 'uBoxB'] as const) s.uniforms[k] = mood[k];
  s.fragmentShader = s.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (all(greaterThan(vAt, uBoxA)) && all(lessThan(vAt, uBoxB))) discard;');
  s.vertexShader = s.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec4 extra;\nvarying vec4 vWall;\nvarying float vFar;\nvarying vec3 vFace;\nvarying vec3 vAt;')
    .replace('#include <project_vertex>', '#include <project_vertex>\nvWall = extra;\nvFar = -mvPosition.z;\nvFace = normal;\nvAt = (modelMatrix * vec4(transformed, 1.0)).xyz;');
  s.fragmentShader = s.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
varying vec4 vWall;
varying float vFar;
varying vec3 vFace;
varying vec3 vAt;
uniform vec4 uPattern[${HOUSES.length}];
uniform vec3 uExtras[${HOUSES.length}];
uniform float uNight; uniform float uHour; uniform vec3 uAir; uniform float uGrain; uniform float uRich; uniform vec3 uBoxA; uniform vec3 uBoxB;
${MIRROR_GLSL}
/** Light that comes out of the wall or bounces off its panes. */
vec3 vShine;
float dice(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
/** A room behind a window. at: metres from its left wall and floor, way: into the room, size: width, height, depth. on: is the lamp lit? */
vec3 room(vec2 at, vec3 way, vec3 size, vec2 number, float on, vec3 day, bool office) {
  vec3 t = vec3((way.x > 0.0 ? size.x - at.x : -at.x) / (abs(way.x) < 1e-4 ? 1e-4 : way.x), (way.y > 0.0 ? size.y - at.y : -at.y) / (abs(way.y) < 1e-4 ? 1e-4 : way.y), size.z / max(way.z, 1e-3));
  float near = min(t.x, min(t.y, t.z));
  vec3 p = vec3(at, 0.0) + way * near;
  float tint = dice(number + 2.0);
  vec3 paint = office ? mix(vec3(0.62, 0.64, 0.64), vec3(0.5, 0.55, 0.58), tint) : tint < 0.4 ? vec3(0.74, 0.7, 0.62) : tint < 0.6 ? vec3(0.62, 0.7, 0.68) : tint < 0.8 ? vec3(0.76, 0.66, 0.55) : vec3(0.68, 0.68, 0.7);
  vec3 c = paint;
  float lamp = 0.0;
  if (near == t.y) {
    if (way.y > 0.0) {
      c = vec3(0.8);
      vec2 q = office ? abs(fract(p.xz / vec2(2.4, 2.4)) - 0.5) : abs(p.xz / size.xz - 0.5);
      lamp = step(max(q.x, q.y * (office ? 0.45 : 1.0)), office ? 0.11 : 0.07);
    } else c = office ? vec3(0.27, 0.29, 0.31) : mix(vec3(0.42, 0.3, 0.2), vec3(0.6, 0.57, 0.52), step(0.5, tint));
  } else if (near == t.z) {
    // a door, a picture, a cupboard or a sofa against the wall
    vec2 q = p.xy / size.xy;
    if (abs(q.x - 0.24 - 0.5 * dice(number + 4.0)) < 0.12 && q.y < 0.72) c = vec3(0.33, 0.24, 0.17) * (0.8 + 0.4 * tint);
    else if (abs(q.x - 0.7 + 0.4 * dice(number + 6.0)) < 0.1 && abs(q.y - 0.6) < 0.1) c = vec3(dice(number + 7.0), dice(number + 8.0), dice(number + 9.0)) * 0.6 + 0.1;
  }
  // furniture stands low in the room
  float line = 0.8 + 0.5 * dice(number + 11.0);
  if (way.z > 0.0) {
    float f = (size.z * (0.35 + 0.3 * tint));
    vec3 g = vec3(at, 0.0) + way * (f / max(way.z, 1e-3));
    float from = size.x * 0.6 * dice(number + 12.0);
    if (f / max(way.z, 1e-3) < near && g.y < line && g.x > from && g.x < from + size.x * 0.45) {
      c = office ? vec3(0.2, 0.21, 0.22) : mix(vec3(0.32, 0.24, 0.2), vec3(0.24, 0.3, 0.36), dice(number + 13.0));
      p = g;
    }
  }
  float deep = p.z / size.z;
  float corner = smoothstep(0.0, 0.5, min(min(p.y, size.y - p.y), min(p.x, size.x - p.x) + (near == t.x ? 0.5 : 0.0)));
  vec3 warm = mix(vec3(1.0, 0.76, 0.48), vec3(0.92, 0.96, 1.0), office ? 0.9 : step(0.62, dice(number + 21.0)) * 0.75);
  return c * (0.6 + 0.4 * corner) * (day * (0.07 + 0.5 * exp(-p.z * 0.85)) + on * warm * (0.72 - 0.25 * deep)) + on * lamp * warm * 1.5;
}`,
    )
    .replace(
      '#include <color_fragment>',
      /* glsl */ `#include <color_fragment>
vShine = vec3(0.0);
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
  // daylight is softer at the foot of a wall, where the street and other houses are near
  float foot = 0.8 + 0.2 * smoothstep(0.0, 14.0, vWall.y);
  diffuseColor.rgb *= foot;
  vec3 wall = diffuseColor.rgb;
  if (h < 0.0) {
    // the open ground floor of an HDB block: dark, with columns
    float post = step(0.82, fract(vWall.x / 5.0));
    diffuseColor.rgb = mix(wall * 0.42, wall * 0.92, post);
    vShine = uNight * (1.0 - post) * 0.5 * vec3(0.9, 0.95, 1.0); // the void deck is lit all night
  } else if (w.z > 0.0 && vWall.w - vWall.y > 0.7) {
    vec2 cell = vec2(vWall.x / w.y, h / w.x);
    vec2 f = fract(cell);
    vec2 blur = clamp(vec2(vFar) * vec2(0.0011 / w.y, 0.0011 / w.x), 0.0, 0.5);
    vec2 a = smoothstep(vec2(0.5) - 0.5 * w.zw - blur, vec2(0.5) - 0.5 * w.zw + blur, f) * (1.0 - smoothstep(vec2(0.5) + 0.5 * w.zw - blur, vec2(0.5) + 0.5 * w.zw + blur, f));
    float pane = a.x * a.y;
    vec2 number = floor(cell) + luck * 97.0;
    float some = dice(number);
    // from far away the windows melt into one even tone
    float detail = 1.0 - smoothstep(700.0, 1800.0, vFar);
    float close = 1.0 - smoothstep(70.0, 240.0, vFar);
    bool curtain = more.x > 0.7;
    float bars = 1.0, frame = 0.0, cloth = 0.0, up = 0.5, shade = 1.0;
    vec3 fabric = vec3(0.6);
    vec2 in01 = (f - (vec2(0.5) - 0.5 * w.zw)) / w.zw;
    if (close > 0.0 && uGrain > 0.0) {
      // where the window sits in the wall: a frame, a shadow under the upper edge, curtains, a sill and rain streaks
      vec2 metre = w.zw * vec2(w.y, w.x);
      up = in01.y;
      vec2 edge = min(in01, 1.0 - in01) * metre;
      frame = 1.0 - step(curtain ? 0.035 : 0.055, min(edge.x, edge.y));
      float wings = max(1.0, floor(metre.x / 0.9 + 0.5));
      bars = step(abs(fract(in01.x * wings) - 0.5) * (metre.x / wings), 0.5 * metre.x / wings - 0.022);
      shade = 1.0 - 0.45 * smoothstep(0.28, 0.0, (1.0 - in01.y) * metre.y);
      float drape = dice(floor(cell) + luck * 13.0);
      cloth = more.x < 0.3 ? step(in01.x, 0.16 + drape * 0.34) + step(1.0 - 0.16 - drape * 0.3, in01.x) : more.x < 0.7 ? 0.0 : step(1.0 - in01.y, floor(some * 4.0) * 0.17); // offices have blinds
      cloth = clamp(cloth, 0.0, 1.0);
      fabric = curtain ? vec3(0.66, 0.66, 0.63) * (0.9 + 0.1 * step(0.5, fract(h * 14.0))) : mix(vec3(0.72, 0.68, 0.6), vec3(0.5, 0.56, 0.58), step(0.5, dice(floor(cell) + 4.0))) * (0.88 + 0.12 * sin(in01.x * metre.x * 26.0) * (1.0 - smoothstep(10.0, 40.0, vFar)));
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
    // people are home in the evening and asleep at night; offices empty out after seven
    float home = uHour > 17.0 ? 1.0 - smoothstep(21.5, 24.0, uHour) * 0.85 : uHour < 5.5 ? 0.08 : 0.08 + smoothstep(5.3, 6.6, uHour) * 0.4;
    float work = uHour > 12.0 ? 1.0 - smoothstep(18.5, 22.5, uHour) * 0.75 : 0.2;
    float share = k == 5 || k == 10 ? work * 0.7 : k == 6 || k == 11 ? (uHour > 9.0 && uHour < 22.5 ? 0.85 : 0.25) : k == 7 || k == 8 || k == 12 ? 0.15 : home * 0.62;
    // one room can have several windows
    float wide = curtain || k == 6 ? 4.0 : 1.0;
    vec2 inner = vec2(floor(cell.x / wide), floor(cell.y)) + luck * 31.0;
    float on = uNight * step(1.0 - share, dice(inner + 7.0)) * (0.45 + 0.55 * dice(inner + 9.0));

    // the glass itself. Every pane hangs a little differently and none is quite flat, so each one mirrors another piece of the town
    vec3 look = normalize(vAt - cameraPosition), n = normalize(vFace);
    float ripple = close * 0.006 * (sin(in01.x * 5.0 + some * 40.0) + sin(in01.y * 7.0 + some * 17.0));
    vec3 lean = vec3(dice(number + 1.0) - 0.5, dice(number + 2.0) - 0.5, dice(number + 3.0) - 0.5) * (curtain ? 0.02 : 0.05) * (1.0 - smoothstep(40.0, 420.0, vFar)) * detail + ripple;
    vec3 back = reflect(look, normalize(n + lean));
    float square = clamp(-dot(look, n), 0.0, 1.0);
    float coat = mix(0.06, 0.4, more.x);
    float bounce = coat + (1.0 - coat) * pow(1.0 - square, 5.0);
    vec3 mirror = mirrored(back, 0.004 + 0.06 * (1.0 - detail)) * mix(vec3(1.0), luck < 0.4 ? vec3(0.78, 0.92, 1.0) : luck < 0.7 ? vec3(0.86, 0.97, 0.94) : vec3(0.96, 0.95, 0.9), more.x);
    vec3 day = uSkyC + uSunC * 0.35;
    // behind it: a real room when one is near, only the dark of a room from further away
    vec3 behind = day * mix(vec3(0.045, 0.055, 0.06), vec3(0.09, 0.12, 0.135), more.x * 0.5 + 0.5 * some) + on * mix(vec3(1.0, 0.74, 0.42), vec3(0.88, 0.94, 1.0), curtain ? 0.85 : step(0.6, dice(inner + 21.0)) * 0.7) * (0.3 + 0.35 * some);
    if (uRich > 0.5 && close > 0.02) {
      vec3 t = normalize(vec3(n.z, 0.0, -n.x));
      float way = dot(t, dFdx(vAt)) * dFdx(vWall.x) + dot(t, dFdy(vAt)) * dFdy(vWall.x) < 0.0 ? -1.0 : 1.0;
      vec3 size = vec3(w.y * wide, w.x, curtain ? 8.0 : 4.2);
      vec2 at = vec2(fract(cell.x / wide) * size.x, f.y * size.y);
      behind = mix(behind, room(at, vec3(dot(look, t) * way, look.y, max(-dot(look, n), 0.02)), size, inner, on, day, curtain), close);
    }
    vec3 hung = fabric * (0.42 * uSkyC + 0.4 * uSunC * max(dot(n, uSunAt), 0.0) + on * vec3(0.75, 0.56, 0.36) * 0.6);
    behind = mix(behind, hung, cloth * close * 0.92) * mix(1.0, shade, close);
    vec3 glass = behind * (1.0 - bounce) + mirror * bounce;
    float solid_ = close * max(frame, 1.0 - bars);
    float cover = mix(w.z * w.w * 0.85, pane, detail);
    vec3 metal = curtain ? vec3(0.22, 0.24, 0.25) : vec3(0.7, 0.71, 0.7);
    diffuseColor.rgb = mix(wall, metal, cover * solid_) * (1.0 - cover * (1.0 - solid_));
    vShine = glass * cover * (1.0 - solid_);
    if (k < 2) {
      // a band at every floor, and one painted stripe up the block
      float band = step(0.9, f.y);
      diffuseColor.rgb = mix(diffuseColor.rgb, wall * 1.06, band * detail);
      vec3 stripe = luck < 0.25 ? vec3(0.72, 0.36, 0.26) : luck < 0.5 ? vec3(0.27, 0.45, 0.5) : luck < 0.75 ? vec3(0.76, 0.6, 0.3) : vec3(0.42, 0.52, 0.36);
      float on2 = step(0.86, fract(vWall.x / 23.0 + luck * 3.0));
      diffuseColor.rgb = mix(diffuseColor.rgb, stripe, on2 * (1.0 - pane * detail) * 0.75);
    }
  }
}`,
    )
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
if (vWall.z < -2.0) totalEmissiveRadiance += diffuseColor.rgb * (0.08 + 0.3 * uNight) * vec3(1.0, 0.94, 0.82);
else totalEmissiveRadiance += vShine;`);
  outdoor(s);
};

/** A real pane of glass, as in the shop fronts and open houses near the player: clear when one looks straight through, a mirror at a flat angle. */
export function pane(m: MeshLambertMaterial, coat: number): MeshLambertMaterial {
  m.onBeforeCompile = (s: WebGLProgramParametersWithUniforms) => {
    for (const k of ['uTopC', 'uLowC', 'uSunAt', 'uSunC', 'uSkyC'] as const) s.uniforms[k] = mood[k];
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt; varying vec3 vFace;').replace('#include <project_vertex>', '#include <project_vertex>\nvAt = (modelMatrix * vec4(transformed, 1.0)).xyz; vFace = normalize(mat3(modelMatrix) * normal);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vAt; varying vec3 vFace;\n${MIRROR_GLSL}`).replace('#include <opaque_fragment>', `{
  vec3 look = normalize(vAt - cameraPosition), n = normalize(vFace);
  if (dot(look, n) > 0.0) n = -n;
  float bounce = ${coat.toFixed(2)} + ${(1 - coat).toFixed(2)} * pow(1.0 - clamp(-dot(look, n), 0.0, 1.0), 5.0);
  vec3 back = mirrored(reflect(look, normalize(n + 0.012 * vec3(mSoft(vAt.xy * 0.9), mSoft(vAt.zy * 0.7), mSoft(vAt.xz * 0.8)))), 0.004);
  outgoingLight = mix(outgoingLight * 0.35, back, bounce);
  diffuseColor.a = clamp(diffuseColor.a + bounce, 0.0, 0.96);
}
#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => `pane${coat}`;
  return m;
}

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
