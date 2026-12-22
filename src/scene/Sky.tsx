import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { type AmbientLight, BufferAttribute, type DirectionalLight, DoubleSide, type HemisphereLight, InstancedBufferAttribute, InstancedBufferGeometry, MathUtils, type Mesh, type OrthographicCamera, ShaderMaterial, Vector3 } from "three";
import { useBarrie } from "@/barrie/store";
import { useLook } from "@/lib/look";
import { currentSkin } from "@/lib/theme";
import { effects, loadWeather, momentAt, useSky, useSkyMode } from "@/sim/sky";
import { useTwin } from "@/sim/store";
import { useXray } from "@/sim/xray";
import { type Daylight, daylight, SKY_U, sun } from "./daylight";
import type { Rig } from "./lighting";
import { quality } from "./quality";
import { KeyLight } from "./Shadows";

/** Seconds for the light to settle on a new moment. */
const EASE = 0.55;
/** Faster than this (days a second) the time bar is racing through whole days: the hour is held so the light doesn't flicker. */
const RACE = 1.5;
/** How often the moment is read again while nothing else changes (s). */
const REREAD = 5;

/** The lamps by the roads follow this (Context.tsx). */
export const lamps = { k: 1 };

/**
 * The scene's lights. Under the real sky they follow the sun and weather at
 * the site for the moment on view, easing from one to the next; under studio
 * light, and in Scan and Field, they are the look's own (lighting.ts).
 */
export function SkyLights({ rig, dark }: { rig: Rig; dark: boolean }) {
  const look = useLook();
  const mode = useSkyMode((s) => s.mode);
  // Barrie is one closed room: the sky never reaches it.
  const site = useBarrie((s) => s.site);
  const real = mode === "real" && look !== "scan" && look !== "field" && site === "kent";
  const scene = useThree((s) => s.scene);
  const amb = useRef<AmbientLight>(null);
  const hemi = useRef<HemisphereLight>(null);
  const key = useRef<DirectionalLight>(null);
  const rim = useRef<DirectionalLight>(null);
  const goal = useRef<Daylight | null>(null);
  const read = useRef(1e9);
  const first = useRef(true);
  const seen = useRef<unknown>(null);

  useWeather();

  useEffect(() => {
    sun.on = real;
    read.current = 1e9;
    first.current = true;
    if (real) return;
    // Studio light: hand everything back to the look.
    SKY_U.uSkyOn.value = 0;
    lamps.k = 1;
    amb.current?.color.set(rig.ambient[0]);
    if (amb.current) amb.current.intensity = rig.ambient[1];
    hemi.current?.color.set(rig.hemi[0]);
    if (hemi.current) hemi.current.intensity = rig.hemi[2];
    key.current?.color.set(rig.key.color);
    if (key.current) key.current.intensity = rig.key.k;
    if (rim.current && rig.rim) rim.current.intensity = rig.rim.k;
    scene.environmentIntensity = rig.studio.k;
    sun.dir.set(...rig.key.from).normalize();
  }, [real, rig, scene]);

  useFrame((_, dt) => {
    if (!real) return;
    const st = useTwin.getState();
    const report = useSky.getState().reports.kent;
    follow(st.viewDays, dt);
    const stamp = `${steadyHour(st.viewDays)}|${report?.fetched}`;
    read.current += dt;
    if (read.current > REREAD || stamp !== seen.current) {
      read.current = 0;
      seen.current = stamp;
      const g = daylight(momentAt("kent", steadyHour(st.viewDays)), rig, dark);
      // Atlas has no surroundings, and a white patch round the model would read as a plinth.
      if (currentSkin().id === "atlas") g.fx.y = 0;
      goal.current = g;
    }
    const g = goal.current;
    if (!g) return;
    const k = first.current ? 1 : 1 - Math.exp(-dt / EASE);
    first.current = false;
    sun.dir.lerp(g.dir, k).normalize();
    sun.soft = MathUtils.lerp(sun.soft, g.soft, k);
    amb.current!.intensity = MathUtils.lerp(amb.current!.intensity, g.ambientK, k);
    hemi.current!.color.lerp(g.hemi, k);
    hemi.current!.intensity = MathUtils.lerp(hemi.current!.intensity, g.hemiK, k);
    key.current!.color.lerp(g.key, k);
    key.current!.intensity = MathUtils.lerp(key.current!.intensity, g.keyK, k);
    if (rim.current) rim.current.intensity = MathUtils.lerp(rim.current.intensity, g.rimK, k);
    scene.environmentIntensity = MathUtils.lerp(scene.environmentIntensity, g.envK, k);
    SKY_U.uSkyOn.value = 1;
    SKY_U.uSkyOut.value.lerp(g.out, k);
    SKY_U.uSkyFar.value.lerp(g.far, k);
    SKY_U.uSkyFx.value.lerp(g.fx, k);
    SKY_U.uSkySnow.value.copy(g.snow);
    SKY_U.uSkyTone.value = dark ? 0.2 : 0.95;
    SKY_U.uSkyDrifts.value = dark ? 0.12 : 0.6;
    SKY_U.uSkyDrift.value.x += dt * 1.4;
    SKY_U.uSkyDrift.value.y += dt * 0.5;
    lamps.k = MathUtils.lerp(lamps.k, g.lamps, k);
  });

  return (
    <>
      <ambientLight ref={amb} color={rig.ambient[0]} intensity={rig.ambient[1]} />
      <hemisphereLight ref={hemi} args={rig.hemi} />
      <KeyLight rig={rig} lightRef={key} />
      {rig.rim ? <directionalLight ref={rim} position={rig.rim.from} color={rig.rim.color} intensity={rig.rim.k} /> : null}
      {real ? <Falling dark={dark} /> : null}
    </>
  );
}

/** The moment to light: the one on view, or the same hour as now while the time bar races past. */
const pace = { at: 0, speed: 0 };
function follow(viewDays: number, dt: number) {
  const v = Math.abs(viewDays - pace.at) / Math.max(dt, 1e-3);
  pace.at = viewDays;
  // A single jump is not racing: only movement kept up for a few frames counts.
  pace.speed = MathUtils.damp(pace.speed, Math.min(v, 20), 5, dt);
}
const steadyHour = (viewDays: number) => (pace.speed > RACE ? Math.round(viewDays) : viewDays);

/** Keeps both sites' weather fresh while the app is in front. */
function useWeather() {
  const site = useBarrie((s) => s.site);
  useEffect(() => {
    const go = () => document.visibilityState === "visible" && void loadWeather(site);
    go();
    const t = setInterval(go, 60_000);
    document.addEventListener("visibilitychange", go);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", go);
    };
  }, [site]);
}

/* Rain and snow --------------------------------------------------------- */

const DROPS = 2600;
const CEILING = 16;

/**
 * Rain or snow over what is out of doors, in one draw call. Drops live in a
 * box that follows the view and wraps, so there are always as many on screen
 * whatever the zoom; none fall into the roofless rooms.
 */
function Falling({ dark }: { dark: boolean }) {
  const ref = useRef<Mesh>(null);
  const camera = useThree((s) => s.camera) as OrthographicCamera;
  const size = useThree((s) => s.size);
  const still = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  const { geo, mat } = useMemo(() => {
    const geo = new InstancedBufferGeometry();
    geo.setAttribute("position", new BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    let seed = 11;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    geo.setAttribute("aSeed", new InstancedBufferAttribute(Float32Array.from({ length: DROPS * 4 }, rnd), 4));
    geo.instanceCount = 0;
    const mat = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      uniforms: {
        uT: { value: 0 },
        /** View centre on the ground, and the size of the box round it. */
        uAt: { value: new Vector3() },
        uSpan: { value: 100 },
        /** Metres per screen pixel. */
        uPx: { value: 0.1 },
        uSnow: { value: 0 },
        uK: { value: 0 },
        uWind: { value: new Vector3() },
        uColor: { value: new Vector3(1, 1, 1) },
        uIn: SKY_U.uSkyIn,
      },
      vertexShader: `
attribute vec4 aSeed;
uniform float uT, uSpan, uPx, uSnow, uK;
uniform vec3 uAt, uWind;
uniform vec4 uIn;
varying float vA;
varying vec2 vQ;
void main() {
  float speed = mix(17.0, 1.7, uSnow) * (0.8 + 0.4 * aSeed.w);
  float life = ${CEILING.toFixed(1)} / speed;
  float f = fract(uT / life + aSeed.y);
  float y = ${CEILING.toFixed(1)} * (1.0 - f);
  vec3 vel = vec3(uWind.x, -speed, uWind.z);
  // Where it lands, wrapped into the box round the view.
  vec2 g = (aSeed.xz - 0.5) * uSpan;
  g = uAt.xz + mod(g - uAt.xz + 0.5 * uSpan, uSpan) - 0.5 * uSpan;
  vec3 p = vec3(g.x, y, g.y) - vec3(vel.x, 0.0, vel.z) * (y / speed);
  p.xz += uSnow * 0.35 * sin(uT * (0.7 + aSeed.w) + aSeed.xz * 40.0);
  vec2 d = max(uIn.xy - g, g - uIn.zw);
  float outside = smoothstep(0.0, 1.5, max(d.x, d.y));
  vec4 a = viewMatrix * vec4(p, 1.0);
  vec2 dir = (viewMatrix * vec4(-normalize(vel), 0.0)).xy;
  float along = length(dir);
  dir = along > 1e-3 ? dir / along : vec2(0.0, 1.0);
  float wide = mix(max(1.0 * uPx, 0.012), max((1.6 + 1.6 * aSeed.w) * uPx, 0.035), uSnow);
  float len = mix((0.55 + 0.5 * aSeed.w) * max(1.0, 18.0 * uPx) * along, wide, uSnow);
  a.xy += position.x * wide * vec2(dir.y, -dir.x) + (position.y - 0.5 * uSnow) * len * dir;
  vQ = vec2(position.x * 2.0, position.y * 2.0 - 1.0);
  // Seen from straight above, streaks are only points: leave them out.
  vA = uK * outside * mix(smoothstep(0.12, 0.5, along), 1.0, uSnow) * smoothstep(0.0, 0.06, f) * (0.55 + 0.45 * aSeed.w);
  gl_Position = vA > 0.004 ? projectionMatrix * a : vec4(2.0, 2.0, 2.0, 1.0);
}`,
      fragmentShader: `
uniform vec3 uColor;
uniform float uSnow;
varying float vA;
varying vec2 vQ;
void main() {
  float a = mix(1.0 - vQ.y * vQ.y, 1.0 - smoothstep(0.35, 1.0, length(vQ)), uSnow);
  gl_FragColor = vec4(uColor, a * vA);
}`,
    });
    return { geo, mat };
  }, []);
  useEffect(() => () => (geo.dispose(), mat.dispose()), [geo, mat]);

  const now = useRef({ rain: 0, snow: 0, t: 9 });
  const fwd = useMemo(() => new Vector3(), []);
  useFrame((_, raw) => {
    const mesh = ref.current;
    if (!mesh) return;
    const dt = Math.min(raw, 0.1);
    const u = mat.uniforms;
    const n = now.current;
    n.t += dt;
    if (n.t > 0.4) {
      n.t = 0;
      const st = useTwin.getState();
      const w = momentAt("kent", steadyHour(st.viewDays)).weather;
      const fx = effects(w);
      n.rain = fx.rain;
      n.snow = fx.snow;
      // The wind blows away from where it comes from; km/h eased so a gale still falls rather than flies.
      const from = (w.windFrom * Math.PI) / 180;
      const k = Math.min(w.wind / 3.6, 14) * 0.45;
      u.uWind.value.set(Math.sin(from) * k, 0, -Math.cos(from) * k);
    }
    const snow = n.snow > 0 ? 1 : 0;
    const want = still || quality.level === 0 || useXray.getState().mode === "isolate" ? 0 : Math.max(n.rain, n.snow);
    if (u.uK.value < 0.01) u.uSnow.value = snow;
    const top = dark ? (snow ? 0.75 : 0.34) : snow ? 0.95 : 0.4;
    const target = u.uSnow.value === snow ? want * top : 0;
    u.uK.value = MathUtils.damp(u.uK.value, target, 2.5, dt);
    mesh.visible = u.uK.value > 0.01;
    if (!mesh.visible) return;
    geo.instanceCount = Math.round(DROPS * (0.35 + 0.65 * want) * (quality.level < 2 ? 0.5 : 1));
    u.uT.value = (u.uT.value + dt) % 3600;
    if (dark) u.uColor.value.set(0.78, 0.86, 0.98);
    else if (snow) u.uColor.value.set(1, 1, 1);
    else u.uColor.value.set(0.36, 0.45, 0.57);
    // The ground in the middle of the view, and enough of it to fill the view at this tilt.
    fwd.set(0, 0, -1).transformDirection(camera.matrixWorld);
    const y = Math.min(fwd.y, -0.2);
    u.uAt.value.copy(camera.position).addScaledVector(fwd, -camera.position.y / y);
    u.uPx.value = 1 / camera.zoom;
    u.uSpan.value = Math.min(260, Math.max(size.width, size.height / -y) / camera.zoom + 20);
  });

  return <mesh ref={ref} geometry={geo} material={mat} visible={false} frustumCulled={false} renderOrder={40} raycast={() => null} userData={{ noFocus: true }} />;
}
