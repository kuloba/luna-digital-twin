import type CameraControls from "camera-controls";
import { MathUtils, type OrthographicCamera, Spherical, Vector3 } from "three";
import { hudInsets, withNav } from "@/lib/hud";
import { cameraNav, type SliceNav } from "@/lib/camera-nav";
import { isBarrie } from "@/barrie/store";
import { ZONE_BY_ID } from "@/sim/layout";
import { axesFor } from "@/sim/section";
import { twin, type CameraRequest } from "@/sim/store";

/**
 * Side views cut the campus open. The camera has no perspective, so moving it
 * forward changes nothing but what falls behind it: whatever is nearer than its
 * near plane is not drawn (and can't be clicked, and loses its label). So the
 * cut is simply where the camera stands, and it is read back from there.
 */

/** Level enough to slice (from the horizon up). */
export const LEVEL = MathUtils.degToRad(84);
/** How far the camera stands off when nothing is cut away (DIST in Scene.tsx). */
const FAR = 220;
/** The camera's near plane, and how far behind the cut the point it turns about sits. */
const NEAR = 1;
const PIVOT = 5;
/** Easing of a move between slices (s). */
const GLIDE = 0.16;

const sp = new Spherical();
const t = new Vector3();
const p = new Vector3();

export function attachSlices(c: CameraControls, camera: OrthographicCamera, width: () => number): SliceNav & { tick(dt: number): void; hold(): void } {
  let cut: number | null = null;
  let goal: number | null = null;
  let across: number | null = null;

  const level = () => {
    c.getSpherical(sp, true);
    return sp.phi > LEVEL && !isBarrie() && !twin().exec;
  };

  const read: SliceNav["read"] = () => {
    if (!level()) return undefined;
    const azimuth = sp.theta;
    const a = axesFor(azimuth);
    const { x, z } = camera.position;
    const w = width();
    const hud = withNav(hudInsets(w));
    const mid = x * a.r[0] + z * a.r[1];
    return {
      azimuth,
      d: MathUtils.clamp(x * a.f[0] + z * a.f[1] + NEAR - a.front, 0, a.depth),
      left: mid + (hud.left - w / 2) / camera.zoom,
      right: mid + (w / 2 - hud.right) / camera.zoom,
    };
  };

  /** Stand the camera so the cut is `d` metres in, keeping what is on screen where it is. */
  const place = (d: number, du: number) => {
    c.getSpherical(sp, true);
    const a = axesFor(sp.theta);
    c.getTarget(t, true);
    const along = a.front + d + PIVOT - (t.x * a.f[0] + t.z * a.f[1]);
    t.x += a.f[0] * along + a.r[0] * du;
    t.z += a.f[1] * along + a.r[1] * du;
    sp.radius = d > 0.01 ? PIVOT + NEAR : FAR;
    p.setFromSpherical(sp).add(t);
    void c.setLookAt(p.x, p.y, p.z, t.x, t.y, t.z, false);
  };

  /** The start of a move by hand: stop any flight, and let the HUD know. */
  const begin = () => {
    if (goal !== null || across !== null) return;
    cameraNav.current?.takeOver();
    window.dispatchEvent(new Event("luna:camera-user"));
  };

  return {
    read,
    to({ d, u }, glide) {
      const now = read();
      if (!now) return;
      begin();
      const a = axesFor(now.azimuth);
      if (d !== undefined) {
        goal = MathUtils.clamp(d, 0, a.depth);
        cut = glide ? (cut ?? now.d) : goal;
      }
      if (u !== undefined) {
        const half = (now.right - now.left) / 2;
        // With the whole width on screen there is nowhere to go sideways.
        if (half * 2 < a.u1 - a.u0) across = MathUtils.clamp(u, a.u0 + Math.min(half, 6), a.u1 - Math.min(half, 6));
      }
    },
    nudge(metres) {
      const now = read();
      if (!now) return false;
      goal = null;
      cut = null;
      const d = MathUtils.clamp(now.d + metres, 0, axesFor(now.azimuth).depth);
      if (d !== now.d) place(d, 0);
      return true;
    },
    hold() {
      cut = goal = across = null;
    },
    tick(dt) {
      if (goal === null && across === null) {
        // Tilted up off the horizon: the whole campus comes back, turning about the place that was cut open.
        c.getSpherical(sp, true);
        if (sp.radius < FAR - 1 && sp.phi <= LEVEL && !isBarrie()) void c.dollyTo(FAR, true);
        return;
      }
      const now = read();
      if (!now) return void (cut = goal = across = null);
      const k = 1 - Math.exp(-Math.min(dt, 0.1) / GLIDE);
      let d = now.d;
      if (goal !== null) {
        cut = (cut ?? now.d) + (goal - (cut ?? now.d)) * k;
        if (Math.abs(goal - cut) < 0.02) cut = goal;
        d = cut;
        if (cut === goal) cut = goal = null;
      }
      let du = 0;
      if (across !== null) {
        const off = across - (now.left + now.right) / 2;
        du = Math.abs(off) < 0.03 ? off : off * Math.min(1, k * 2.4);
        if (du === off) across = null;
      }
      place(d, du);
    },
  };
}

/** Where to cut for a flight in a side view, so the thing it goes to is not hidden behind the rest of the campus. */
export function cutFor({ target: [x, , z], extent: [w, , depth] }: CameraRequest, azimuth: number): number {
  if (w > 90) return 0;
  const a = axesFor(azimuth);
  const st = twin();
  const half = (sx: number, sz: number) => (Math.abs(sx * a.f[0]) + Math.abs(sz * a.f[1])) / 2;
  const at = x * a.f[0] + z * a.f[1] - a.front;
  const sel = st.selectedId ? st.sim.assets[st.selectedId] : undefined;
  if (sel && Math.hypot(sel.position[0] - x, sel.position[2] - z) < 0.5) {
    const turned = Math.abs(Math.sin(sel.rotationY ?? 0)) > 0.7;
    return Math.max(0, at - half(sel.size[turned ? 2 : 0], sel.size[turned ? 0 : 2]) - 0.6);
  }
  const zone = st.focus === "SITE" ? undefined : ZONE_BY_ID[st.focus];
  if (zone && Math.abs(zone.bounds[2] - zone.bounds[0] - w) < 0.1) return Math.max(0, at - half(w, depth) + 0.4);
  return Math.max(0, at - 1.5);
}

/** The camera distance and pivot that put the cut `d` metres in while looking at a target. */
export function standAt(d: number, azimuth: number, x: number, z: number): { x: number; z: number; radius: number } {
  if (d <= 0.01) return { x, z, radius: FAR };
  const a = axesFor(azimuth);
  const along = Math.max(0, a.front + d + PIVOT - (x * a.f[0] + z * a.f[1]));
  const tx = x + a.f[0] * along, tz = z + a.f[1] * along;
  return { x: tx, z: tz, radius: tx * a.f[0] + tz * a.f[1] - a.front - d + NEAR };
}
