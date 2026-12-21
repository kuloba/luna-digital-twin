import type CameraControls from "camera-controls";
import { MathUtils, type OrthographicCamera, Vector3 } from "three";

/**
 * Map-style navigation for the twin, tuned for MacBook trackpads:
 *
 * - two-finger swipe pans across the ground plane, tracking the fingers;
 * - pinch zooms toward the cursor (Chrome/Firefox send ctrl+wheel, Safari
 *   sends gesture events), with the page itself never zooming;
 * - a real mouse wheel zooms in steps toward the cursor;
 * - drag keeps camera-controls' own pan / rotate.
 *
 * Wheel and pinch are read on the scene's host element, which also holds the
 * HTML labels, tags and pins drawn over the 3D view, so a swipe that passes
 * over a label keeps panning instead of stalling. Sideways swipes anywhere on
 * the page are kept from triggering the browser's back / forward navigation.
 *
 * Trackpad pans and pinches are eased: each event adds to a pending move that
 * a frame loop plays out on an exponential curve (PAN_TAU), so input reads as
 * a glide rather than a series of steps, and a soft response curve gives fine
 * control on slow swipes and a little extra reach on fast ones. macOS's own
 * momentum events carry the glide on after the fingers lift.
 *
 * Mouse wheel vs trackpad follows Mapbox GL's approach: line-mode deltas
 * and Firefox/Safari's 4.000244 multiples are wheels, tiny or sideways
 * deltas are trackpads, a lone large integer step is a wheel, and anything
 * still ambiguous is treated as a trackpad (the audience is on MacBooks).
 */

/** Smoothing for user zoom: settles in roughly 200 ms. */
export const USER_SMOOTH = 0.08;
/** Smoothing for scripted camera flights (tour, fly-to). */
export const FLIGHT_SMOOTH = 0.45;
/** One button press or key press. */
export const ZOOM_STEP = 1.6;

/** Pinch: Chrome's ctrl+wheel deltas sum to ~100 over a full pinch → ~3×. */
const PINCH_RATE = 0.011;
/** Mouse wheel: one 100 px notch ≈ 1.25×. */
const WHEEL_RATE = 0.0022;
/** Safari gesture scale is ~2–3 over a full pinch; a touch of gain makes it ~3×. */
const GESTURE_GAIN = 1.1;
/** Gap that starts a new wheel gesture (ms). */
const SESSION_GAP = 200;
/** Time constant of the pan / pinch easing (s): ~63% of a move lands in this time, ~95% in 3×. */
const PAN_TAU = 0.05;
/** Response curve: slow swipes move at LOW× the finger, fast flicks rise toward HIGH×. */
const PAN_GAIN_LOW = 0.92;
const PAN_GAIN_HIGH = 1.3;
/** Per-event delta (px) where the response curve is half-way. */
const PAN_GAIN_MID = 28;

/** Gain for one trackpad delta: a smooth S-curve between PAN_GAIN_LOW and PAN_GAIN_HIGH. */
function panGain(dx: number, dy: number) {
  const m = Math.hypot(dx, dy);
  const t = (m * m) / (m * m + PAN_GAIN_MID * PAN_GAIN_MID);
  return PAN_GAIN_LOW + (PAN_GAIN_HIGH - PAN_GAIN_LOW) * t;
}

/** Whether something between `t` and `stop` scrolls itself in this direction (a list in a card, say). */
function scrollsWithin(t: EventTarget | null, stop: Element, dx: number, dy: number) {
  const horizontal = Math.abs(dx) > Math.abs(dy);
  for (let n = t instanceof Element ? t : null; n && n !== stop; n = n.parentElement) {
    if (!(n instanceof HTMLElement)) continue;
    const cs = getComputedStyle(n);
    if (horizontal) {
      if (!/(auto|scroll)/.test(cs.overflowX) || n.scrollWidth <= n.clientWidth + 1) continue;
      if (dx < 0 ? n.scrollLeft > 0 : n.scrollLeft + n.clientWidth < n.scrollWidth - 1) return true;
    } else {
      if (!/(auto|scroll)/.test(cs.overflowY) || n.scrollHeight <= n.clientHeight + 1) continue;
      if (dy < 0 ? n.scrollTop > 0 : n.scrollTop + n.clientHeight < n.scrollHeight - 1) return true;
    }
  }
  return false;
}

type Kind = "mouse" | "trackpad";

interface SafariGestureEvent extends UIEvent {
  scale: number;
  clientX: number;
  clientY: number;
}

export interface Navigator {
  /** Zoom by a factor about a client-space point (defaults to the given centre). */
  zoomBy(factor: number, clientX: number, clientY: number, animate: boolean): void;
  pan(dxPx: number, dyPx: number): void;
  /** Stop any flight where it is, so user input continues from what is on screen. */
  takeOver(): void;
  dispose(): void;
}

const v1 = new Vector3();
const v2 = new Vector3();
const v3 = new Vector3();

/**
 * @param el the WebGL canvas (pointer and touch input)
 * @param host the element holding the canvas and its HTML labels (wheel and pinch input); defaults to `el`
 */
export function attachNavigation(c: CameraControls, camera: OrthographicCamera, el: HTMLElement, host: HTMLElement = el): Navigator {
  let zoomEnd = camera.zoom;
  let lastWheel = 0;
  let kind: Kind | null = null;
  let gesture: { z0: number } | null = null;

  const moving = () => {
    c.getTarget(v1, false);
    c.getTarget(v2, true);
    return v1.distanceToSquared(v2) > 1e-6 || Math.abs(camera.zoom - zoomEnd) > 1e-4 || c.active;
  };

  const takeOver = () => {
    const busy = moving();
    // A user zoom still easing in keeps its end value, so quick presses add up.
    if (busy && c.smoothTime !== FLIGHT_SMOOTH) return;
    if (busy) {
      // Freeze at the current pose instead of jumping to the flight's end.
      c.getTarget(v1, false);
      c.getPosition(v2, false);
      c.getFocalOffset(v3, false);
      void c.setLookAt(v2.x, v2.y, v2.z, v1.x, v1.y, v1.z, false);
      void c.setFocalOffset(v3.x, v3.y, v3.z, false);
      void c.zoomTo(camera.zoom, false);
    }
    zoomEnd = camera.zoom;
    c.smoothTime = USER_SMOOTH;
  };

  const zoomBy = (factor: number, clientX: number, clientY: number, animate: boolean) => {
    const z0 = zoomEnd;
    const z1 = MathUtils.clamp(z0 * factor, c.minZoom, c.maxZoom);
    if (Math.abs(z1 - z0) < 1e-6) return;
    c.smoothTime = USER_SMOOTH;
    const r = el.getBoundingClientRect();
    // Keep the world point under the cursor fixed: the ortho view is
    // width/zoom wide, so the cursor's world offset from centre shrinks by (1/z0 − 1/z1).
    const k = 1 / z0 - 1 / z1;
    const nx = clientX - r.left - r.width / 2;
    const ny = clientY - r.top - r.height / 2;
    void c.truck(nx * k, ny * k, animate);
    void c.zoomTo(z1, animate);
    zoomEnd = z1;
  };

  const pan = (dx: number, dy: number) => {
    c.getTarget(v1, true);
    const groundY = v1.y;
    void c.truck(dx / zoomEnd, dy / zoomEnd, false);
    // truck() moves in the screen plane; slide back along the view ray so the
    // pivot stays on the same ground height (invisible in an ortho view).
    c.getTarget(v1, true);
    c.getPosition(v2, true);
    v3.subVectors(v1, v2).normalize();
    if (Math.abs(v3.y) > 1e-3) {
      const t = (v1.y - groundY) / v3.y;
      v1.addScaledVector(v3, -t);
      v2.addScaledVector(v3, -t);
      void c.setLookAt(v2.x, v2.y, v2.z, v1.x, v1.y, v1.z, false);
    }
  };

  // Eased trackpad input: pending pan (px) and pinch (log zoom) play out each frame.
  const pending = { x: 0, y: 0, z: 0, cx: 0, cy: 0 };
  let raf = 0;
  let last = 0;
  const clearPending = () => {
    pending.x = pending.y = pending.z = 0;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  };
  const tick = (now: number) => {
    raf = 0;
    // A scripted flight took the camera: drop what is left of the user's move.
    if (c.smoothTime === FLIGHT_SMOOTH) return clearPending();
    const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
    last = now;
    const k = 1 - Math.exp(-dt / PAN_TAU);
    let sx = pending.x * k;
    let sy = pending.y * k;
    let sz = pending.z * k;
    // Land the tail exactly instead of creeping for ever.
    if (Math.abs(pending.x) < 0.05 && Math.abs(pending.y) < 0.05) (sx = pending.x), (sy = pending.y);
    if (Math.abs(pending.z) < 1e-4) sz = pending.z;
    pending.x -= sx;
    pending.y -= sy;
    pending.z -= sz;
    if (sx || sy) pan(sx, sy);
    if (sz) zoomBy(Math.exp(sz), pending.cx, pending.cy, false);
    if (pending.x || pending.y || pending.z) raf = requestAnimationFrame(tick);
  };
  const kick = () => {
    if (raf) return;
    last = performance.now();
    raf = requestAnimationFrame(tick);
  };
  const easePan = (dx: number, dy: number) => {
    const g = panGain(dx, dy);
    pending.x += dx * g;
    pending.y += dy * g;
    kick();
  };
  const easePinch = (logZoom: number, cx: number, cy: number) => {
    pending.z += logZoom;
    pending.cx = cx;
    pending.cy = cy;
    kick();
  };

  const classify = (e: WheelEvent): Kind => {
    if (e.deltaMode !== 0) return "mouse";
    if (e.deltaX !== 0) return "trackpad";
    const a = Math.abs(e.deltaY);
    if (a === 0 || a < 4) return "trackpad";
    if (a % 4.000244140625 === 0) return "mouse";
    if (Number.isInteger(e.deltaY) && a >= 50) return "mouse";
    return "trackpad";
  };

  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const now = performance.now();
    const fresh = now - lastWheel > SESSION_GAP;
    lastWheel = now;
    if (fresh) {
      takeOver();
      kind = null;
      window.dispatchEvent(new Event("luna:camera-user"));
    }
    const line = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    if (e.ctrlKey) {
      // Trackpad pinch in Chrome/Firefox (or ctrl+wheel). Safari pinches arrive as gestures.
      if (gesture) return;
      easePinch(-e.deltaY * line * PINCH_RATE, e.clientX, e.clientY);
      return;
    }
    kind ??= classify(e);
    if (kind === "mouse") zoomBy(Math.exp(-e.deltaY * (e.deltaMode === 1 ? 33 : line) * WHEEL_RATE), e.clientX, e.clientY, true);
    else easePan(e.deltaX * line, e.deltaY * line);
  };
  // Over the HTML labels the wheel lands on the label, not the canvas: still the map's,
  // unless the label holds something that scrolls (a long note, say).
  const onHostWheel = (e: WheelEvent) => {
    if (!e.ctrlKey && e.target !== el && scrollsWithin(e.target, host, e.deltaX, e.deltaY)) return;
    onWheel(e);
  };

  const onGestureStart = (e: Event) => {
    e.preventDefault();
    takeOver();
    window.dispatchEvent(new Event("luna:camera-user"));
    gesture = { z0: zoomEnd };
  };
  const onGestureChange = (e: Event) => {
    e.preventDefault();
    if (!gesture) return;
    const g = e as SafariGestureEvent;
    const want = gesture.z0 * Math.pow(g.scale, GESTURE_GAIN);
    // Ease toward the pinch's zoom: what is on screen plus what is still to play out.
    easePinch(Math.log(want / zoomEnd) - pending.z, g.clientX, g.clientY);
  };
  const onGestureEnd = (e: Event) => {
    e.preventDefault();
    gesture = null;
  };
  // Grabbing the scene mid-flight continues from what is on screen.
  const onPointerDown = () => {
    clearPending();
    takeOver();
  };

  // Touch screens: one finger pans, two fingers pan by their midpoint and
  // pinch-zoom about it (camera-controls' own touch handling is switched off).
  const touches = new Map<number, { x: number; y: number }>();
  let prevMid: { x: number; y: number; d: number } | null = null;
  const touchMid = () => {
    const pts = [...touches.values()];
    if (pts.length === 1) return { x: pts[0].x, y: pts[0].y, d: 0 };
    const [a, b] = pts;
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) };
  };
  const onTouchDown = (e: PointerEvent) => {
    if (e.pointerType !== "touch") return;
    takeOver();
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    el.setPointerCapture?.(e.pointerId);
    prevMid = touches.size <= 2 ? touchMid() : prevMid;
  };
  const onTouchMove = (e: PointerEvent) => {
    if (e.pointerType !== "touch" || !touches.has(e.pointerId)) return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size > 2 || !prevMid) return;
    const m = touchMid();
    // Content follows the fingers.
    pan(-(m.x - prevMid.x), -(m.y - prevMid.y));
    if (touches.size === 2 && prevMid.d > 0 && m.d > 0) zoomBy(m.d / prevMid.d, m.x, m.y, false);
    prevMid = m;
  };
  const onTouchUp = (e: PointerEvent) => {
    if (e.pointerType !== "touch") return;
    touches.delete(e.pointerId);
    prevMid = touches.size ? touchMid() : null;
  };

  // The page must never zoom, and a sideways swipe must never go back / forward a page:
  // block both over the HUD too, unless the swipe is scrolling something sideways.
  const blockPageZoom = (e: WheelEvent) => {
    if (e.ctrlKey) return e.preventDefault();
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && !scrollsWithin(e.target, document.documentElement, e.deltaX, 0)) e.preventDefault();
  };
  const blockGesture = (e: Event) => e.preventDefault();

  host.addEventListener("wheel", onHostWheel, { passive: false });
  host.addEventListener("gesturestart", onGestureStart);
  host.addEventListener("gesturechange", onGestureChange);
  host.addEventListener("gestureend", onGestureEnd);
  el.addEventListener("pointerdown", onPointerDown, { capture: true });
  el.addEventListener("touchstart", onPointerDown, { capture: true, passive: true });
  el.addEventListener("pointerdown", onTouchDown);
  el.addEventListener("pointermove", onTouchMove);
  el.addEventListener("pointerup", onTouchUp);
  el.addEventListener("pointercancel", onTouchUp);
  el.style.touchAction = "none";
  document.addEventListener("wheel", blockPageZoom, { passive: false });
  document.addEventListener("gesturestart", blockGesture);
  document.addEventListener("gesturechange", blockGesture);

  return {
    zoomBy,
    pan,
    takeOver() {
      clearPending();
      takeOver();
    },
    dispose() {
      clearPending();
      host.removeEventListener("wheel", onHostWheel);
      host.removeEventListener("gesturestart", onGestureStart);
      host.removeEventListener("gesturechange", onGestureChange);
      host.removeEventListener("gestureend", onGestureEnd);
      el.removeEventListener("pointerdown", onPointerDown, { capture: true });
      el.removeEventListener("touchstart", onPointerDown, { capture: true });
      el.removeEventListener("pointerdown", onTouchDown);
      el.removeEventListener("pointermove", onTouchMove);
      el.removeEventListener("pointerup", onTouchUp);
      el.removeEventListener("pointercancel", onTouchUp);
      document.removeEventListener("wheel", blockPageZoom);
      document.removeEventListener("gesturestart", blockGesture);
      document.removeEventListener("gesturechange", blockGesture);
    },
  };
}

/** Set by the scene's camera rig; the HUD's zoom buttons and keys call it. */
export const cameraNav: {
  current?: Navigator;
  zoomStep?: (dir: 1 | -1) => void;
  rotateStep?: (dir: 1 | -1) => void;
  /** Where the camera is resting (or heading), for saving a view. */
  pose?: () => import("@/sim/store").CameraPose;
  /** A small JPEG of the twin as drawn (no HUD), for a saved view's card. */
  thumbnail?: (w?: number, h?: number) => string | undefined;
  /** The camera's world-to-view matrix (column-major), read each frame by the view cube. */
  viewMatrix?: () => ArrayLike<number>;
  /** Heading and tilt the camera is at (radians). */
  angle?: () => { azimuth: number; polar: number };
  /** Orbit by a drag on the view cube (radians). */
  orbit?: (dAzimuth: number, dPolar: number) => void;
} = {};
