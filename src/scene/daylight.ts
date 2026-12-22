import { Color, MathUtils, Vector2, Vector3, Vector4 } from "three";
import { effects, type Moment } from "@/sim/sky";
import type { Rig } from "./lighting";

/**
 * Turns a moment's sun and weather (src/sim/sky.ts) into light for the scene.
 *
 * The look stays in charge: its key, fills and colours are the starting point
 * and the sky leans on them. The buildings are drawn without roofs, so the key
 * light would fall into every room; instead rooms keep their own working light
 * whatever the hour, the glasshouse follows the day part way, and only what is
 * out of doors goes dark, wet or white. That is done in the shared shader
 * (Focus.tsx), by where a surface stands.
 *
 * Compass: north is +z and east is -x, as on the view cube.
 */

/** Where the light comes from now, eased by Sky.tsx and followed by Shadows.tsx. `on` is false under the look's own steady light. */
export const sun = { on: false, dir: new Vector3(0, 1, 0), soft: 0.09 };

/** The same light for the painted surroundings: where a shadow lands per metre of height, and which way is lit. */
export const FALL_U = { uFall: { value: new Vector2(0.44, -0.67) }, uFrom: { value: new Vector3(0, 1, 0) } };

/** Called when the key light turns. */
export function lightTurned(dir: Vector3) {
  FALL_U.uFrom.value.copy(dir);
  FALL_U.uFall.value.set(-dir.x / dir.y, -dir.z / dir.y);
}

/** The walls of the main block, and the glasshouse inside them. */
const INDOORS = new Vector4(-58.4, -30.4, 58.4, 32.4);
const GLASS = new Vector4(-58.4, 3.6, -1.6, 32.4);

export const SKY_U = {
  /** How far the sky applies at all: 0 under studio light. */
  uSkyOn: { value: 0 },
  /** What daylight does to a surface out of doors (output space). */
  uSkyOut: { value: new Vector3(1, 1, 1) },
  /** The same for the surroundings, which are drawn far quieter than the campus and so need more of it to show the hour. */
  uSkyFar: { value: new Vector3(1, 1, 1) },
  /** Wet, lying snow, drifting cloud shade, mist. */
  uSkyFx: { value: new Vector4() },
  /** How bright lying snow may be. */
  uSkySnow: { value: new Vector3(1, 1, 1) },
  /** The brightest ground under it, for telling road from lawn. */
  uSkyTone: { value: 0.2 },
  /** Where the cloud shade has drifted to (metres). */
  /** How much of the snow is left between the drifts. */
  uSkyDrifts: { value: 1 },
  uSkyDrift: { value: new Vector2() },
  uSkyIn: { value: INDOORS },
  uSkyGlass: { value: GLASS },
};

export const SKY_DECL = `#ifdef FOCUS_SOFT
#define WET_DARK 0.14
#else
#define WET_DARK 0.26
#endif
uniform float uSkyOn;
uniform vec3 uSkyOut;
uniform vec3 uSkyFar;
uniform vec4 uSkyFx;
uniform vec3 uSkySnow;
uniform float uSkyTone;
uniform float uSkyDrifts;
uniform vec2 uSkyDrift;
uniform vec4 uSkyIn;
uniform vec4 uSkyGlass;
float skyBox(vec4 r, vec2 p) {
  vec2 d = max(r.xy - p, p - r.zw);
  return max(d.x, d.y);
}
float skyHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float skyNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(skyHash(i), skyHash(i + vec2(1.0, 0.0)), f.x), mix(skyHash(i + vec2(0.0, 1.0)), skyHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
`;

/** Rain leaves flat ground glossy, more so where it pools. */
export const SKY_ROUGH = `
  if (uSkyOn * uSkyFx.x > 0.01 && vFocusY < 0.4 && skyBox(uSkyIn, vFocusXZ) > 0.0)
    roughnessFactor = mix(roughnessFactor, mix(0.5, 0.16, smoothstep(0.45, 0.7, skyNoise(vFocusXZ * 0.35))), uSkyOn * uSkyFx.x);
`;

export const SKY_FRAG = `
  vec3 skyN = cross(dFdx(vec3(vFocusXZ.x, vFocusY, vFocusXZ.y)), dFdy(vec3(vFocusXZ.x, vFocusY, vFocusXZ.y)));
  if (uSkyOn > 0.0) {
    float outBy = skyBox(uSkyIn, vFocusXZ);
    // It all fades out before the ground plane ends, so its edge never shows against the page.
    float out01 = smoothstep(-0.05, 0.05, outBy) * (1.0 - smoothstep(110.0, 215.0, outBy));
    float day01 = max(out01, 0.4 * (1.0 - smoothstep(-0.05, 0.05, skyBox(uSkyGlass, vFocusXZ))));
    #ifdef FOCUS_SOFT
    bool shows = uFocusKind.y < 0.5;
    #else
    bool shows = uFocusKind.y < 0.5 && uFocusKind.z < 0.5;
    #endif
    if (shows && day01 > 0.0) {
      #if defined(SKY_LIQUID)
      // Level and colour of a liquid are readings: they dim only a little.
      vec3 lit = mix(vec3(1.0), uSkyOut, 0.3);
      #elif defined(FOCUS_SOFT)
      vec3 lit = uSkyFar;
      #else
      vec3 lit = uSkyOut;
      #endif
      if (uSkyFx.z > 0.0) lit *= 1.0 - uSkyFx.z * smoothstep(0.35, 0.75, skyNoise((vFocusXZ + uSkyDrift) * 0.021) * 0.7 + skyNoise((vFocusXZ + uSkyDrift) * 0.06) * 0.3);
      vec3 sc = fc * mix(vec3(1.0), lit, day01);
      float up01 = abs(skyN.y) / max(length(skyN), 1e-9);
      sc *= 1.0 - uSkyFx.x * out01 * WET_DARK * smoothstep(0.5, 0.95, up01);
      #ifndef SKY_LIQUID
      if (uFocusKind.w > 0.5 && uSkyFx.y > 0.001) {
        // What lies under it still shows: roads stay darker than lawns, and markings and kerbs can be made out.
        vec3 cover = uSkySnow * (0.86 + 0.14 * up01) * mix(vec3(1.0), uSkyOut, 0.85) * (0.96 + 0.08 * skyNoise(vFocusXZ * 0.08));
        float hold = smoothstep(0.35, 0.8, up01) * 0.88;
        #ifdef FOCUS_SOFT
        float bed = smoothstep(0.0, uSkyTone, dot(sc, vec3(0.2126, 0.7152, 0.0722)));
        cover *= mix(0.72, 1.12, bed);
        // It lies in drifts, and traffic keeps the roads mostly clear: an even film would only read as haze.
        float drift = skyNoise(vFocusXZ * 0.045) * 0.65 + skyNoise(vFocusXZ * 0.17 + 7.0) * 0.35;
        hold *= mix(0.3, 1.0, bed) * mix(uSkyDrifts, 1.0, smoothstep(0.42, 0.6, drift));
        // Crowns and hedges are only dusted.
        hold = vFocusY > 0.4 ? smoothstep(0.2, 1.0, up01) * 0.42 : hold * 0.8;
        #endif
        sc = mix(sc, cover, uSkyFx.y * out01 * hold);
      }
      #endif
      fc = mix(fc, sc, uSkyOn);
      lum = dot(fc, vec3(0.2126, 0.7152, 0.0722));
    }
    // Mist thickens with distance from the campus, toward the page.
    fo = max(fo, uSkyOn * uSkyFx.w * out01 * 0.85 * smoothstep(0.0, 70.0, skyBox(uSkyIn, vFocusXZ)));
  }
`;

/* The numbers ----------------------------------------------------------- */

export interface Daylight {
  dir: Vector3;
  soft: number;
  key: Color;
  keyK: number;
  hemi: Color;
  hemiK: number;
  ambientK: number;
  rimK: number;
  envK: number;
  out: Vector3;
  far: Vector3;
  fx: Vector4;
  snow: Vector3;
  /** Lamps out of doors, 0 by day to 1 at night. */
  lamps: number;
}

const RAD = Math.PI / 180;
/** Lower than this a shadow would cross the whole campus and the rooms would lie in the shade of their walls, so the light is held up. */
const LOWEST = 33;
const HIGHEST = 66;

const SUN: [el: number, color: string][] = [[-1, "#ff9d6a"], [5, "#ffb884"], [14, "#ffdab2"], [28, "#ffecd6"], [50, "#fff8ee"]];
const MOON = new Color("#b2cdee");
const GREY = new Color("#e6ecf4");
const a = new Color(), b = new Color();

function sunColor(el: number, into: Color) {
  let i = 0;
  while (i < SUN.length - 2 && el > SUN[i + 1][0]) i++;
  const [e0, c0] = SUN[i], [e1, c1] = SUN[i + 1];
  return into.set(c0).lerp(b.set(c1), MathUtils.clamp((el - e0) / (e1 - e0), 0, 1));
}

/** Out of doors at night, at the edge of day and by day, per mode. Light mode sits on a white page, so its night is an evening. */
const OUT = {
  darkFar: { night: new Vector3(0.3, 0.34, 0.44), dusk: new Vector3(0.5, 0.4, 0.37), day: new Vector3(0.56, 0.55, 0.52), grey: new Vector3(0.48, 0.5, 0.53) },
  lightFar: { night: new Vector3(0.74, 0.78, 0.88), dusk: new Vector3(0.95, 0.88, 0.84), day: new Vector3(0.96, 0.965, 0.96), grey: new Vector3(0.93, 0.95, 0.97) },
  dark: { night: new Vector3(0.52, 0.59, 0.68), dusk: new Vector3(0.94, 0.8, 0.76), day: new Vector3(1.14, 1.13, 1.1), grey: new Vector3(0.9, 0.95, 1) },
  light: { night: new Vector3(0.76, 0.8, 0.89), dusk: new Vector3(0.97, 0.9, 0.87), day: new Vector3(1, 1, 1), grey: new Vector3(0.9, 0.925, 0.95) },
};

export function daylight(m: Moment, rig: Rig, dark: boolean): Daylight {
  const { az, el } = m.sun;
  const fx = effects(m.weather);
  const cloud = Math.max(m.weather.cloud, fx.rain || fx.snow ? 0.85 : 0, fx.fog * 0.9);
  const thick = MathUtils.smoothstep(cloud, 0.35, 1);
  // 0 at the end of civil twilight, 1 with the sun clear of the horizon.
  const day = MathUtils.smoothstep(el, -6, 8);
  const up = el > -4;

  const shown = MathUtils.clamp(LOWEST + Math.max(0, el) * 0.72, LOWEST, HIGHEST) * RAD;
  // After dark the moon takes the look's own place for the light.
  const dir = up ? new Vector3(-Math.sin(az * RAD) * Math.cos(shown), Math.sin(shown), Math.cos(az * RAD) * Math.cos(shown)) : new Vector3(...rig.key.from).normalize();

  const key = sunColor(el, a.clone()).lerp(GREY, thick * 0.75);
  key.lerp(MOON, (1 - day) * 0.35).lerp(b.set(rig.key.color), 0.4);
  const outside = (o: (typeof OUT)[keyof typeof OUT]) =>
    o.night
      .clone()
      .lerp(o.dusk, MathUtils.smoothstep(el, -8, 0))
      .lerp(o.day, MathUtils.smoothstep(el, 0, 14))
      // Cloud greys the day; at night there is little left to take.
      .lerp(o.grey, thick * 0.85 * day);

  return {
    dir,
    soft: rig.soft * MathUtils.lerp(1, 3, thick),
    key,
    keyK: rig.key.k * MathUtils.lerp(0.62, 1.06, day) * (1 - thick * 0.42 * day),
    hemi: new Color(rig.hemi[0]).lerp(MOON, (1 - day) * 0.15).lerp(GREY, thick * day * 0.4),
    hemiK: rig.hemi[2] * MathUtils.lerp(0.9, 1, day) * (1 + thick * 0.3 * day),
    ambientK: rig.ambient[1] * (1 + thick * 0.2),
    rimK: (rig.rim?.k ?? 0) * (1 - thick * 0.5 * day),
    envK: rig.studio.k * MathUtils.lerp(0.85, 1, day),
    out: outside(OUT[dark ? "dark" : "light"]),
    far: outside(OUT[dark ? "darkFar" : "lightFar"]),
    fx: new Vector4(fx.wet, fx.lying, day * MathUtils.smoothstep(cloud, 0.15, 0.4) * (1 - MathUtils.smoothstep(cloud, 0.7, 0.95)) * (dark ? 0.22 : 0.07), fx.fog),
    snow: dark ? new Vector3(0.24, 0.26, 0.295) : new Vector3(0.93, 0.945, 0.965),
    lamps: 1 - MathUtils.smoothstep(el, -4, 3),
  };
}
