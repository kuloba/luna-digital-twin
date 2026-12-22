import { CameraControls } from "@react-three/drei";
import { useCovered, useStudio } from "@/studio/state";
import { PerfProbe } from "./PerfProbe";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Suspense, useEffect, useRef, useState } from "react";
import { MathUtils, type OrthographicCamera, Spherical, Vector3 } from "three";
import { hudInsets, todayInsets, useNavOpen, withNav } from "@/lib/hud";
import { useLook } from "@/lib/look";
import { isDockLook } from "@/lib/skins";
import { dockLeads } from "@/sim/tools";
import { currentLook } from "@/lib/theme";
import { twin, useTwin, type CameraRequest } from "@/sim/store";
import { zoneAt } from "@/sim/layout";
import { ColdChain } from "./ColdChain";
import { HarvestToPack } from "./Process";
import { Propagation } from "./Propagation";
import { RoomPlant } from "./RoomPlant";
import { EdgeNode, TankFarm } from "./TankFarm";
import { GrowTowers } from "./Towers";
import { Facility } from "./Facility";
import { FocusField } from "./Focus";
import { rigFor } from "./lighting";
import { mounted } from "./arrive";
import { drawn, Post } from "./Post";
import { SiteContext } from "./Context";
import { Glasshouse } from "./Glasshouse";
import { AlertBeacons, EdgeFlow, FlowPaths, Heatmap, SelectionMarker, TraceRoute } from "./Overlays";
import { LunaScan } from "./LunaScan";
import { Robots } from "./Robots";
import { attachNavigation, cameraNav, FLIGHT_SMOOTH, ZOOM_STEP } from "./navigation";
import { attachSlices, cutFor, LEVEL, standAt } from "./slice";
import { SLICE_MAP_H, useSliceUi } from "@/hud/slice-ui";
import { SkyLights } from "./Sky";
import { Stages } from "./Stages";
import { Static } from "./Static";
import { StudioLight } from "./StudioLight";
import { SpatialTags } from "./Tags";
import { PinnedCards } from "./Pins";
import { NoteMarkers } from "./NoteMarkers";
import { LunaPins } from "./LunaPins";
import { LunaPoint } from "./LunaPoint";
import { pickedZone, ZonePicker } from "./ZonePicker";
import { BarrieRoom } from "./BarrieRoom";
import { isBarrie, useBarrie } from "@/barrie/store";
import { barrieInsets } from "@/hud/BarriePanel";

/**
 * 3D: a low isometric view from the south-west, glasshouse at the upper right.
 * 2D: a flat plan straight down, glasshouse top right. (Polar 0 exactly would
 * lose the azimuth, so the plan view sits a hair off vertical.)
 */
export const VIEWS = {
  "3d": { azimuth: MathUtils.degToRad(158), polar: MathUtils.degToRad(69) },
  /** Today: the same heading from higher up, so going to work is a crane down to the cockpit's angle. */
  today: { azimuth: MathUtils.degToRad(158), polar: MathUtils.degToRad(44) },
  "2d": { azimuth: MathUtils.degToRad(180), polar: 1e-3 },
} as const;
const dirFor = ({ azimuth, polar }: { azimuth: number; polar: number }) =>
  new Vector3(Math.sin(polar) * Math.sin(azimuth), Math.cos(polar), Math.sin(polar) * Math.cos(azimuth));
const DIR = dirFor(VIEWS["3d"]);
const DIST = 220;
/** How far 3D tilts toward the horizon, unless a view cube face asked for a straight side view. */
const TILT_MAX = MathUtils.degToRad(78);
/** Smoothing for the two cinematic moves (seconds; CameraControls damps toward the target). */
const CRANE_SMOOTH = 0.85;
/** Wider than this (metres across the free area) and you are looking at the whole campus. */
const CAMPUS_SCALE = 118;
/** Narrower than this and you are inside whichever zone is in the middle of the view. */
const ZONE_SCALE = 100;

/**
 * Device-pixel budget: full retina on laptop screens, scaled back on big
 * external displays so a 5K monitor doesn't render 4× the pixels of a laptop.
 */
const PIXEL_BUDGET = 6.5e6;
const budgetDpr = () => Math.max(1, Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(PIXEL_BUDGET / (window.innerWidth * window.innerHeight))));

function useDprBudget() {
  const [dpr, setDpr] = useState(budgetDpr);
  useEffect(() => {
    const on = () => setDpr(budgetDpr());
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return dpr;
}

export function Scene() {
  const select = useTwin((s) => s.select);
  const dpr = useDprBudget();
  // The palette is read as meshes mount, so a theme change remounts the world (the camera rig stays put).
  const theme = useTwin((s) => s.theme);
  const skin = useTwin((s) => s.skin);
  const look = `${theme}-${skin}`;
  const lookId = useLook();
  const rig = rigFor(lookId, skin, theme === "dark");
  const site = useBarrie((s) => s.site);
  // Behind a full page nothing is drawn, so the page gets the whole machine. The first build still runs, so the twin is ready to go back to.
  const ready = useTwin((s) => s.sceneReady);
  const onPage = useStudio((s) => s.panel !== null);
  const covered = useCovered();
  // Loading behind the opening report or a page, the campus goes in part by part (Stages.tsx) and nothing is drawn until it is all there.
  const [built, setBuilt] = useState(() => !covered);
  const paused = (onPage && ready) || (!built && site !== "barrie");
  return (
    <Canvas
      orthographic
      frameloop={paused ? "never" : "always"}
      shadows="soft"
      dpr={dpr}
      camera={{ position: [DIR.x * DIST, DIR.y * DIST, DIR.z * DIST], zoom: 8, near: 1, far: 2000 }}
      // Edges are smoothed in Post's own target, so the canvas itself needs no second set of samples.
      gl={{ antialias: false, alpha: true }}
      onPointerMissed={(e) => {
        if (e.type !== "click") return;
        if (isBarrie()) return useBarrie.getState().select(undefined);
        // A click on bare floor first lets go of the selection; with nothing selected, it steps into the zone under it.
        const st = twin();
        const z = pickedZone.current;
        // From Today, a click on the campus or one of its zones cranes down into the cockpit there.
        if (st.exec) {
          if (z) st.land(z);
          else if (pickedZone.campus) st.land("SITE");
          return;
        }
        if (st.selectedId || st.plantId) return select(undefined);
        if (z && z !== st.focus && !st.dragPin) st.flyToZone(z);
        else if (!z && pickedZone.campus && st.focus !== "SITE" && !st.dragPin) st.flyToZone("SITE");
      }}
    >
      <SkyLights key={`l-${look}`} rig={rig} dark={theme === "dark"} />
      <StudioLight key={`e-${look}`} studio={rig.studio} />
      <Rig />
      {site === "barrie" ? (
        <Suspense key={`b-${look}`} fallback={null}>
          <BarrieRoom />
          <Probe />
        </Suspense>
      ) : (
      <Suspense key={look} fallback={null}>
        <Stages step={!built} onDone={() => setBuilt(true)}>
        {/* Atlas shows the campus alone on the paper: no surrounding buildings, trees or map. */}
        {skin === "atlas" ? null : <SiteContext />}
        <Static>
          <Facility />
        </Static>
        <GrowTowers />
        <Static>
          <RoomPlant />
          <Propagation />
          <Glasshouse />
          <HarvestToPack />
          <ColdChain />
          <TankFarm />
          <EdgeNode />
        </Static>
        <Robots />
        <Heatmap />
        <FlowPaths />
        <TraceRoute />
        <EdgeFlow />
        <AlertBeacons />
        <SelectionMarker />
        <ZonePicker />
        <LunaScan />
        <SpatialTags />
        <PinnedCards />
        <NoteMarkers />
        <LunaPins />
        <LunaPoint />
        <FocusField />
        <Probe />
        </Stages>
      </Suspense>
      )}
      {/* Draws the frame. Field is a working plan and Barrie a single room: no soft edges there. */}
      <Post rig={rig} vignette={lookId !== "field" && site !== "barrie"} />
      <PerfProbe />
    </Canvas>
  );
}

function Rig() {
  const ref = useRef<CameraControls>(null);
  const request = useTwin((s) => s.camera);
  const camView = useTwin((s) => s.camView);
  const exec = useTwin((s) => s.exec);
  const todayView = useTwin((s) => s.todayView);
  const view = exec ? (todayView === "2d" ? "2d" : "today") : camView;
  // The canvas runs on under the nav panel, so opening it doesn't resize the canvas: reframe on it instead.
  const navOpen = useNavOpen();
  const { size } = useThree();
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const events = useThree((s) => s.events);
  const get = useThree((s) => s.get);
  const first = useRef(true);
  const lastView = useRef(view);
  const posed = useRef<CameraRequest | undefined>(undefined);
  // Where the last framing put the camera, so the HUD can tell when the user has taken it somewhere else.
  const slices = useRef<ReturnType<typeof attachSlices> | null>(null);
  const framed = useRef<{ zoom: number; target: Vector3 } | null>(null);

  // Trackpad / wheel / Safari-gesture navigation and the HUD's zoom buttons.
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    // drei <Html> labels mount in the same element, so wheel over a label still reaches the map.
    const host = (events.connected as HTMLElement | undefined) ?? gl.domElement.parentElement ?? gl.domElement;
    const nav = attachNavigation(c, camera as OrthographicCamera, gl.domElement, host);
    cameraNav.current = nav;
    slices.current = attachSlices(c, camera as OrthographicCamera, () => get().size.width);
    cameraNav.slice = slices.current;
    cameraNav.zoomStep = (dir) => {
      // Zoom about the middle of the free area between the HUD panels.
      const r = gl.domElement.getBoundingClientRect();
      const hud = withNav(hudInsets(r.width));
      nav.takeOver();
      window.dispatchEvent(new Event("luna:camera-user"));
      nav.zoomBy(dir > 0 ? ZOOM_STEP : 1 / ZOOM_STEP, r.left + (hud.left + r.width - hud.right) / 2, r.top + (hud.top + r.height - hud.bottom) / 2, true);
    };
    // A quarter turn about the point in the middle of the view; flights to other places keep the turn.
    cameraNav.rotateStep = (dir) => {
      nav.takeOver();
      c.smoothTime = FLIGHT_SMOOTH;
      void c.rotate(dir * MathUtils.degToRad(90), 0, true);
    };
    cameraNav.pose = () => {
      const p = c.getPosition(new Vector3(), true);
      const t = c.getTarget(new Vector3(), true);
      const o = c.getFocalOffset(new Vector3(), true);
      const z = c.camera as OrthographicCamera;
      return { position: [p.x, p.y, p.z], target: [t.x, t.y, t.z], zoom: z.zoom, offset: [o.x, o.y, o.z] };
    };
    cameraNav.thumbnail = (w = 320, h = 200) => {
      // The canvas is only readable in the moment it is drawn, so draw it now. (Keeping its buffer would cost a copy of the picture every frame.)
      const st = get();
      st.advance(st.frameloop === "never" ? st.clock.elapsedTime : performance.now(), false);
      const src = gl.domElement;
      const out = document.createElement("canvas");
      out.width = w;
      out.height = h;
      const ctx = out.getContext("2d");
      if (!ctx || !src.width || !src.height) return undefined;
      // Cover-fit the middle of the frame: the HUD panels sit at the edges.
      const k = Math.max(w / src.width, h / src.height) * 1.18;
      const sw = w / k, sh = h / k;
      try {
        ctx.drawImage(src, (src.width - sw) / 2, (src.height - sh) / 2, sw, sh, 0, 0, w, h);
        return out.toDataURL("image/jpeg", 0.78);
      } catch {
        return undefined;
      }
    };
    cameraNav.viewMatrix = () => camera.matrixWorldInverse.elements;
    cameraNav.angle = () => {
      const sp = c.getSpherical(new Spherical(), true);
      return { azimuth: sp.theta, polar: sp.phi };
    };
    cameraNav.orbit = (da, dp) => {
      nav.takeOver();
      c.smoothTime = 0.08;
      void c.rotate(da, dp, true);
      window.dispatchEvent(new Event("luna:camera-user"));
    };
    return () => {
      nav.dispose();
      cameraNav.viewMatrix = undefined;
      cameraNav.angle = undefined;
      cameraNav.orbit = undefined;
      cameraNav.current = undefined;
      cameraNav.slice = undefined;
      slices.current = null;
      cameraNav.zoomStep = undefined;
      cameraNav.rotateStep = undefined;
      cameraNav.pose = undefined;
      cameraNav.thumbnail = undefined;
    };
  }, [camera, gl, get, events.connected]);

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    c.mouseButtons.left = 2; // ACTION.TRUCK (pan)
    c.mouseButtons.right = 1; // ACTION.ROTATE
    c.mouseButtons.wheel = 0; // ACTION.NONE: wheel and pinch are handled in navigation.ts
    c.touches.one = 0; // touch pan / pinch are handled in navigation.ts
    c.touches.two = 0;
    c.touches.three = 0;
    c.dollyToCursor = true;
    c.minZoom = 2.5;
    // Close enough that an isolated tower or tank fills the view.
    c.maxZoom = 220;
    c.smoothTime = FLIGHT_SMOOTH;
    c.draggingSmoothTime = 0.06;
  }, []);

  // The HUD follows the camera: once it settles over a zone at zone scale, the
  // panel, tags and dimming are about that zone; pulled back to campus scale,
  // they are about the whole site. In between, focus stays where it was.
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const t = new Vector3();
    const onRest = () => {
      // In the dock looks the dock leads: moving the camera never picks a place; only a click or a tool does.
      if (dockLeads() || isBarrie()) return;
      const el = gl.domElement.getBoundingClientRect();
      const hud = withNav(hudInsets(el.width));
      const availW = Math.max(320, el.width - hud.right - hud.left - 32);
      const visible = availW / (camera as OrthographicCamera).zoom; // metres across the free area
      c.getTarget(t, true);
      const st = twin();
      if (visible > CAMPUS_SCALE) return st.setFocus("SITE");
      if (visible > ZONE_SCALE) return;
      const z = zoneAt(t.x, t.z);
      if (z) st.setFocus(z);
    };
    // The ask line tucks away while the user moves the camera, and comes back when it rests near the framing.
    const tell = (away: boolean) => window.dispatchEvent(new CustomEvent("luna:camera", { detail: { away } }));
    const onControl = () => tell(true);
    const onRestAway = () => {
      const f = framed.current;
      if (!f) return;
      const z = (camera as OrthographicCamera).zoom;
      c.getTarget(t, true);
      const px = t.distanceTo(f.target) * z;
      tell(z > f.zoom * 1.12 || z < f.zoom * 0.8 || px > 90);
    };
    c.addEventListener("rest", onRest);
    c.addEventListener("rest", onRestAway);
    c.addEventListener("controlstart", onControl);
    window.addEventListener("luna:camera-user", onControl);
    return () => {
      c.removeEventListener("rest", onRest);
      c.removeEventListener("rest", onRestAway);
      c.removeEventListener("controlstart", onControl);
      window.removeEventListener("luna:camera-user", onControl);
    };
  }, [camera, gl]);

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    // Going to a new place keeps the angle the user has turned and tilted the camera to; only
    // switching views (3D/2D, Today/cockpit) or asking for the view you're
    // already in brings back the standard angle.
    const keep = !first.current && lastView.current === view && !request.style && !request.resetAngle && !request.angle;
    lastView.current = view;
    // A face of the view cube may look straight at a side (90°): the tilt range opens to it until the angle is reset.
    const tiltMax = view === "2d" ? VIEWS["2d"].polar : request.angle ? Math.max(TILT_MAX, request.angle.polar) : keep ? Math.max(TILT_MAX, c.maxPolarAngle) : TILT_MAX;
    let angle: Angle | undefined;
    if (request.angle && view !== "2d") angle = request.angle;
    else if (keep) {
      const s = c.getSpherical(new Spherical(), true);
      angle = { azimuth: s.theta, polar: view === "2d" ? VIEWS["2d"].polar : MathUtils.clamp(s.phi, MathUtils.degToRad(22), tiltMax) };
    }
    const f = framing(request, view, size.width, size.height, false, angle);
    const { ty, dir, zoom, offX } = f;
    let { tx, tz, offY } = f;
    let dist = DIST;
    // 3D lets you tilt within a band around the default; 2D stays flat (you can still turn it).
    c.minPolarAngle = view === "2d" ? 0 : MathUtils.degToRad(22);
    c.maxPolarAngle = tiltMax;
    const animate = !first.current;
    first.current = false;
    const fresh = posed.current !== request;
    // The same place framed again (a panel folded, the window resized) keeps the slice; a new place is cut open just in front of it.
    const [was, now] = [posed.current, request];
    const same = !fresh || (!request.angle && !!was && was.target.join() === now.target.join() && was.extent.join() === now.extent.join());
    posed.current = request;
    // Only the request that carries it moves to a pose; a later view switch frames its region as usual.
    if (request.pose && fresh) {
      // A saved view: put the camera back exactly where it was.
      const { position: p, target: t, zoom, offset: o } = request.pose;
      c.smoothTime = CRANE_SMOOTH;
      if (view !== "2d") c.minPolarAngle = 0;
      void c.setLookAt(p[0], p[1], p[2], t[0], t[1], t[2], animate);
      void c.zoomTo(zoom, animate);
      void c.setFocalOffset(o[0], o[1], o[2], animate);
      if (view !== "2d") window.setTimeout(() => (c.minPolarAngle = MathUtils.degToRad(22)), 1600);
      framed.current = { zoom, target: new Vector3(t[0], t[1], t[2]) };
      return;
    }
    const at = angle && angle.polar > LEVEL && !isBarrie() ? angle : undefined;
    const slice = slices.current;
    if (at && slice) {
      const d = same ? (slice.read()?.d ?? 0) : keep ? cutFor(request, at.azimuth) : 0;
      ({ x: tx, z: tz, radius: dist } = standAt(d, at.azimuth, tx, tz));
      // A side view is a low band: lift it clear of the slice map where there is room.
      const spare = (f.availH - f.projH * zoom) / 2;
      if (useSliceUi.getState().open && spare > 0) offY += Math.min(spare, Math.max(0, SLICE_MAP_H - spare)) / zoom;
    }
    slice?.hold();
    c.smoothTime = request.style === "crane" ? CRANE_SMOOTH : FLIGHT_SMOOTH;
    void c.setLookAt(tx + dir.x * dist, ty + dir.y * dist, tz + dir.z * dist, tx, ty, tz, animate);
    // After a few quarter turns, swing back the short way round rather than unwinding every turn.
    c.normalizeRotations();
    void c.zoomTo(zoom, animate);
    // Shift the framed region into the free area between the HUD panels.
    void c.setFocalOffset(offX, offY, 0, animate);
    framed.current = { zoom, target: new Vector3(tx, ty, tz) };
    window.dispatchEvent(new CustomEvent("luna:camera", { detail: { away: false } }));
  }, [request, view, size.width, size.height, navOpen]);

  useFrame((_, dt) => slices.current?.tick(dt));

  return <CameraControls ref={ref} makeDefault />;
}

/**
 * Where the camera goes to frame a request from one of the views: the look-at
 * point, the direction it looks from, the zoom (CSS px per metre) and the focal
 * offset that slides the region into the free area between the HUD panels.
 */
type Angle = { azimuth: number; polar: number };

function framing(request: CameraRequest, view: keyof typeof VIEWS, width: number, height: number, today = false, angle: Angle = VIEWS[view]) {
  const [tx, ty, tz0] = request.target;
  const [w, h, d] = request.extent;
  const { azimuth, polar } = angle;
  const dir = dirFor(angle);
  // From above, the truck yard north of the campus counts too: centre a little further north.
  const tz = view === "2d" && w > 90 ? tz0 + 4 : tz0;
  // Projected footprint of the region from this angle.
  const projW = Math.abs(w * Math.cos(azimuth)) + Math.abs(d * Math.sin(azimuth));
  const projH = (Math.abs(w * Math.sin(azimuth)) + Math.abs(d * Math.cos(azimuth))) * Math.cos(polar) + h * Math.sin(polar);
  const hud = withNav(isBarrie() ? barrieInsets(width) : today ? todayInsets(width) : hudInsets(width));
  const availW = Math.max(320, width - hud.right - hud.left - 32);
  const availH = Math.max(240, height - hud.top - hud.bottom - 16);
  // Leave a little air around zones and assets; the whole site fills the frame.
  // Ember and Halo frame the whole site like an architectural plate under the ask line: a little more air round it.
  const plate = !today && !isBarrie() && isDockLook(currentLook()) && currentLook() !== "pulse";
  const pad = (w > 90 ? (plate ? 0.92 : 1) : 0.86) * (view === "2d" ? 0.86 : 1);
  const zoom = Math.min(availW / projW, availH / projH) * pad;
  return { tx, ty, tz, dir, zoom, projH, availH, offX: (hud.right - hud.left) / 2 / zoom, offY: (hud.bottom - hud.top) / 2 / zoom };
}

/** Exposes the renderer for scripted performance checks (draw calls, triangles). */
function Probe() {
  const gl = useThree((s) => s.gl);
  // Tell the HUD once a full scene has been drawn, so the loader can go.
  const told = useRef(false);
  useFrame(() => {
    if (told.current || drawn.frames < 2) return;
    told.current = true;
    useTwin.setState({ sceneReady: true });
  });
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  // Sits last in the scene, so everything else is in by now.
  useEffect(() => void (mounted.now = true), []);
  useEffect(() => {
    Object.assign(window as object, { __twinGl: gl, __twinScene: scene, __twinCamera: camera });
  }, [gl, scene, camera]);
  return null;
}
