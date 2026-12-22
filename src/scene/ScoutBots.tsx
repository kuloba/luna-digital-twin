import { scoutBotPos } from "@/sim/scout-bots";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { AdditiveBlending, Color, CylinderGeometry, DoubleSide, type Group, type InstancedMesh, Matrix4, NormalBlending, Object3D } from "three";
import { clockNow } from "@/lib/clock";
import { isDark } from "@/lib/theme";
import { twin } from "@/sim/store";
import { noRaycast } from "./Crop";
import { MeshBuilder } from "./mesh-builder";
import { Pickable } from "./primitives";
import { surf } from "./surfaces";

/**
 * LUNA scout bots for vertical (high-wire) crops, modelled on the real robot: a
 * low black drive base on the pipe rail, and a tall black mast with cameras and
 * lamps in bays up one face. Each
 * drives the path between two rows end to end, turns its mast, comes back
 * reading the other row, then moves to the next path, in step with the
 * compartment's scan progress. All bots share one instanced draw per material.
 */

/**
 * Built from photos of the real robot. It faces +x and drives along z.
 * Everything below is in metres above the floor.
 */
/** Heights of the camera and light bays, bottom to top; the last one is on the head that stands above the mast. */
const BAYS = [0.95, 1.52, 2.08, 2.64, 3.16];
const HEAD = 3.5;
const HALF_BAY = 0.125;
/** The mast stands on the deck and is hinged under the handle, so the top half folds down for transport. */
const MAST = { y0: 0.555, hinge: 2.265, y1: 3.32, front: 0.13, back: -0.13 };
/** The recessed column that holds the bays, between a wide cable channel and a narrow rail. */
const COL = { z0: -0.18, z1: 0.13 };
const COL_Z = (COL.z0 + COL.z1) / 2;
/** The drive base: wheels run on the heating pipes, 0.39 m either side of the path. */
const BASE = { y0: 0.215, y1: 0.52, half: 0.36, end: 0.6 };
const WHEEL = { r: 0.145, y: 0.31, z: 0.4, x: 0.385 };

const m4 = new Matrix4();
const move = (x: number, y: number, z: number) => new Matrix4().makeTranslation(x, y, z);
/** Turns a y-axis cylinder to lie along x, then moves it. */
const alongX = (x: number, y: number, z: number) => new Matrix4().makeRotationZ(-Math.PI / 2).premultiply(m4.makeTranslation(x, y, z));

function tones() {
  const dark = isDark();
  // Black powder coat. Never pure black: in a dark aisle the body still has to catch light and show its form.
  return {
    body: dark ? "#2a2d32" : "#2c2f33",
    panel: dark ? "#353a40" : "#3a3e43",
    inside: dark ? "#121416" : "#0e0f11",
    rubber: dark ? "#1f2225" : "#202326",
    steel: "#b9bfc5",
    screw: dark ? "#8d949b" : "#767c83",
    rim: "#b8412f",
    mark: "#dfe3e6",
    lens: "#0a0d14",
  };
}

type P2 = [number, number];
const hyp = (a: P2, b: P2) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** A solid with a convex side profile (x, y; anticlockwise seen from +z), from z0 to z1. */
function prismZ(b: MeshBuilder, shape: P2[], z0: number, z1: number, c: string) {
  b.profileZ(shape, 0, 0, z0, z1, c);
  for (let i = 2; i < shape.length; i++) {
    const [p, q, r] = [shape[0], shape[i - 1], shape[i]];
    b.tri([p[0], p[1], z1], [q[0], q[1], z1], [r[0], r[1], z1], c);
    b.tri([p[0], p[1], z0], [r[0], r[1], z0], [q[0], q[1], z0], c);
  }
}

/** A solid with a convex profile in (z, y), clockwise with z to the right, as wide as `half` either side; `half` is given per corner. */
function prismX(b: MeshBuilder, shape: P2[], half: number[], c: string) {
  const n = shape.length;
  const R = shape.map(([z, y], i) => [half[i], y, z] as [number, number, number]);
  const L = shape.map(([z, y], i) => [-half[i], y, z] as [number, number, number]);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    b.quad(R[i], L[i], L[j], R[j], c);
  }
  for (let i = 2; i < n; i++) {
    b.tri(R[0], R[i - 1], R[i], c);
    b.tri(L[0], L[i], L[i - 1], c);
  }
}

/**
 * The maker's mark, as flat strokes on a side facing `dir` along x: a crested
 * helmet and the four letters. `at` is (x, y, z) of the letters' centre;
 * stacked puts the helmet above them, otherwise it stands to their left.
 */
function makersMark(b: MeshBuilder, x: number, y: number, z: number, h: number, dir: 1 | -1, stacked: boolean, c: string) {
  // u runs left to right as read, so it is -z on the +x side.
  const at = (u: number, v: number): [number, number, number] => [x, y + v * h, z - dir * u * h];
  const stroke = (p: P2, q: P2, w: number) => {
    const l = hyp(p, q) || 1;
    const ox = (-(q[1] - p[1]) / l) * (w / 2), oy = ((q[0] - p[0]) / l) * (w / 2);
    b.quad(at(p[0] - ox, p[1] - oy), at(q[0] - ox, q[1] - oy), at(q[0] + ox, q[1] + oy), at(p[0] + ox, p[1] + oy), c);
  };
  const line = (w: number, ...pts: P2[]) => pts.slice(1).forEach((q, i) => stroke(pts[i], q, w));
  const u0 = stacked ? -1.7 : -0.7;
  const t = 0.22;
  line(t, [u0, -0.5], [u0, 0.5]);
  for (const k of [0.55, 2.75]) line(t, [u0 + k, 0.5], [u0 + k, -0.39], [u0 + k + 0.75, -0.39], [u0 + k + 0.75, 0.5]);
  line(t, [u0 + 1.65, -0.5], [u0 + 1.65, 0.39], [u0 + 2.4, 0.39], [u0 + 2.4, -0.5]);
  // Helmet, facing right: three crest bands sweep over from the brow and down to the neck, with the face filled in under them.
  const [cu, cv, k] = stacked ? [-0.05, 1.75, 1.15] : [-2.1, 0, 0.8];
  for (const [r, a0, tail] of [[0.88, 35, -0.75], [0.6, 40, -0.6], [0.32, 50, -0.4]]) {
    const pts = Array.from({ length: 9 }, (_, i): P2 => {
      const a = ((a0 + ((180 - a0) * i) / 8) * Math.PI) / 180;
      return [cu + Math.cos(a) * r * k, cv + Math.sin(a) * r * k];
    });
    line(0.21 * k, ...pts, [cu - r * k * 0.86, cv + tail * k]);
  }
  const f = (u: number, v: number) => at(cu + u * k, cv + v * k);
  b.quad(f(-0.05, -0.05), f(0.5, -0.12), f(0.92, 0.16), f(0.12, 0.2), c);
  b.quad(f(-0.05, -0.05), f(0.3, -0.75), f(0.48, -0.5), f(0.5, -0.12), c);
}

/** The drive base: a low black car with sloped ends, wedge bumpers, and red-rimmed wheels standing proud of its sides. */
function baseGeometry() {
  const t = tones();
  const b = new MeshBuilder();
  const { y0, y1, half, end } = BASE;
  // Body: straight sides, the shoulders and both ends chamfered.
  const wide = half, top = half - 0.035;
  prismX(b, [[-end, y0], [end, y0], [end + 0.03, y0 + 0.06], [end - 0.02, y1 - 0.03], [-end + 0.02, y1 - 0.03], [-end - 0.03, y0 + 0.06]].reverse() as P2[], [wide, wide, wide, wide, wide, wide], t.body);
  for (const k of [-1, 1]) {
    // Shoulder: the long bevel that catches the light.
    const a = end - 0.02, c = end - 0.055, y = y1 - 0.03;
    const q: [number, number, number][] = [[k * wide, y, a], [k * wide, y, -a], [k * top, y1, -c], [k * top, y1, c]];
    b.quad(...((k > 0 ? q : [q[1], q[0], q[3], q[2]]) as [(typeof q)[0], (typeof q)[0], (typeof q)[0], (typeof q)[0]]), t.panel);
    const e: [number, number, number][] = [[-wide, y, k * a], [wide, y, k * a], [top, y1, k * c], [-top, y1, k * c]];
    b.quad(...((k > 0 ? e : [e[1], e[0], e[3], e[2]]) as [(typeof e)[0], (typeof e)[0], (typeof e)[0], (typeof e)[0]]), t.panel);
  }
  b.quad([-top, y1, end - 0.055], [top, y1, end - 0.055], [top, y1, -end + 0.055], [-top, y1, -end + 0.055], t.panel);
  // Deck plate with its screws, and the round foot the mast turns on.
  b.box(0, y1, 0, 0.52, 0.012, 0.86, t.body, 0.006);
  for (const x of [-0.23, 0.23]) for (let i = 0; i < 5; i++) b.box(x, y1 + 0.011, -0.38 + i * 0.19, 0.012, 0.004, 0.012, t.screw);
  b.add(new CylinderGeometry(0.235, 0.25, 0.03, 32), move(0, y1 + 0.02, 0), t.rubber);
  for (const k of [-1, 1]) {
    // Bumper: a deep wedge ahead of each end, corners cut back in plan.
    prismX(b, [[k * (end - 0.02), 0.2], [k * (end + 0.17), 0.2], [k * (end + 0.17), 0.262], [k * (end + 0.05), 0.335], [k * (end - 0.02), 0.335]].map((p) => p as P2)[k > 0 ? "reverse" : "slice"]() as P2[], k > 0 ? [0.36, 0.36, 0.3, 0.3, 0.36] : [0.36, 0.3, 0.3, 0.36, 0.36], t.rubber);
    // Ports and labels on the end face.
    for (const [x, w] of [[-0.2, 0.05], [-0.12, 0.02], [0.08, 0.07], [0.17, 0.02], [0.21, 0.02]]) b.box(x, 0.435, k * (end + 0.004), w, 0.022, 0.016, t.screw);
    // Wheels: tyre, thin red rim, dark disc, bright hub. A dark arch behind each cuts it out of the body.
    for (const z of [-WHEEL.z, WHEEL.z]) {
      b.add(new CylinderGeometry(WHEEL.r + 0.026, WHEEL.r + 0.026, 0.02, 28), alongX(k * (half - 0.007), WHEEL.y, z), t.inside);
      b.add(new CylinderGeometry(WHEEL.r, WHEEL.r, 0.06, 32), alongX(k * WHEEL.x, WHEEL.y, z), t.rubber);
      b.add(new CylinderGeometry(WHEEL.r - 0.016, WHEEL.r - 0.016, 0.064, 32), alongX(k * WHEEL.x, WHEEL.y, z), t.rim);
      b.add(new CylinderGeometry(WHEEL.r - 0.028, WHEEL.r - 0.028, 0.067, 32), alongX(k * WHEEL.x, WHEEL.y, z), t.panel);
      b.add(new CylinderGeometry(0.028, 0.028, 0.074, 6), alongX(k * WHEEL.x, WHEEL.y, z), t.steel);
    }
    makersMark(b, k * (half + 0.002), 0.335, 0, 0.07, k as 1 | -1, false, t.mark);
  }
  return b.build();
}

/** The mast: two uprights with a recessed column between them, camera bays stacked up it, and a camera head above. */
function mastGeometry() {
  const t = tones();
  const b = new MeshBuilder();
  const { y0, hinge, y1, front, back } = MAST;
  const depth = front - back;
  // Lower and upper halves meet at the hinge; the upper one is a touch slimmer.
  for (const [a, z, s] of [[y0, hinge - 0.006, 0], [hinge + 0.006, y1, 0.008]] as const) {
    const h = z - a, d = depth - s * 2;
    b.box(0, a, (COL.z1 + 0.25) / 2 - s / 2, d, h, 0.25 - COL.z1 - s, t.body, 0.009);
    b.box(0, a, (COL.z0 - 0.25) / 2 + s / 2, d, h, 0.25 + COL.z0 - s, t.body, 0.009);
    b.box(-0.065 + s, a, COL_Z, 0.13, h, COL.z1 - COL.z0, t.inside);
    // Cable channel: a raised cover down the wide upright, and a joint line of screws beside the column.
    b.box(front - s + 0.004, a + 0.03, 0.212 - s, 0.012, h - 0.06, 0.052, t.panel);
    for (let y = a + 0.07; y < z - 0.04; y += 0.14) {
      b.box(front - s, y, COL.z1 + 0.016, 0.004, 0.01, 0.01, t.screw);
      b.box(front - s, y, COL.z0 - 0.034, 0.004, 0.01, 0.01, t.screw);
      for (const k of [-1, 1]) b.box(-0.05, y, k * (0.25 - s), 0.01, 0.01, 0.004, t.screw);
    }
  }
  // Panels fill the column between bays. Each one's top slopes up and back, into the bay above it.
  const x0 = 0, x1 = front - 0.012;
  const edges = [MAST.y0, ...BAYS.flatMap((y) => [y - HALF_BAY, y + HALF_BAY]), MAST.y1];
  for (let i = 0; i < edges.length; i += 2) {
    const lo = edges[i], hi = edges[i + 1];
    const last = i === edges.length - 2;
    prismZ(b, [[x0, lo], [x1, lo], [x1, hi], [x0, last ? hi : hi + 0.07]], COL.z0, COL.z1, t.panel);
    for (const y of [lo + 0.025, hi - 0.025]) for (const z of [COL.z0 + 0.025, COL.z1 - 0.025]) b.box(x1, y, z, 0.005, 0.012, 0.012, t.screw);
  }
  // The foot: a sloped cover leaning out over the deck.
  prismZ(b, [[x1, y0], [x1 + 0.13, y0], [x1 + 0.13, y0 + 0.07], [x1, y0 + 0.24]], COL.z0 - 0.01, COL.z1 + 0.01, t.panel);
  // Camera in each bay, between its two lamps.
  for (const y of BAYS) {
    b.box(x0 + 0.008, y - 0.022, COL_Z, 0.022, 0.044, 0.2, t.panel);
    b.add(new CylinderGeometry(0.018, 0.018, 0.03, 16), alongX(x0 + 0.025, y, COL_Z), t.lens);
  }
  // Round sensor dome over the hinge, and the steel handle that lifts the top half.
  const dome = 2.405;
  b.add(new CylinderGeometry(0.076, 0.088, 0.045, 32), alongX(x1 + 0.022, dome, COL_Z), t.panel);
  b.add(new CylinderGeometry(0.06, 0.076, 0.014, 32), alongX(x1 + 0.051, dome, COL_Z), t.body);
  for (const k of [-1, 1]) {
    b.box(0.13, hinge - 0.03, k * 0.262, 0.17, 0.05, 0.022, t.rubber, 0.006);
    b.add(new CylinderGeometry(0.026, 0.026, 0.03, 16), new Matrix4().makeRotationX(Math.PI / 2).setPosition(0.06, hinge, k * 0.262), t.panel);
  }
  b.rod([0.2, hinge - 0.005, -0.262], [0.2, hinge - 0.005, 0.262], 0.013, t.steel, 10, true);
  // Box and cable on the side of the lower half.
  b.box(0.02, 0.93, 0.285, 0.1, 0.17, 0.07, t.rubber, 0.01);
  b.path([[0.05, 1.1, 0.29], [0.07, 1.17, 0.31], [0.04, 1.2, 0.27], [0.02, 1.16, 0.25]], 0.006, t.rubber, 5);
  // Head: a rail carries it up one side, a slim post up the other; the cross arm holds the top lamps, a camera box hangs off its end.
  b.box(-0.03, y1 - 0.36, -0.285, 0.1, 0.64, 0.05, t.body, 0.01);
  b.box(-0.02, y1, -0.225, 0.03, HEAD - y1, 0.035, t.panel);
  b.rod([-0.01, y1, 0.2], [-0.01, HEAD, 0.2], 0.011, t.panel, 8);
  b.box(-0.01, HEAD - 0.035, -0.02, 0.07, 0.07, 0.46, t.body, 0.01);
  b.box(0.02, HEAD - 0.085, 0.265, 0.14, 0.17, 0.12, t.body, 0.018);
  b.add(new CylinderGeometry(0.036, 0.036, 0.012, 20), alongX(0.093, HEAD + 0.005, 0.265), t.lens);
  b.box(-0.01, HEAD - 0.13, 0.2, 0.05, 0.12, 0.016, t.panel);
  // The mark on the front, between two bays.
  makersMark(b, x1 + 0.002, 1.745, COL_Z, 0.05, 1, true, t.mark);
  return b.build();
}

/** Amber running lights at the front of the base, red at the back. */
function accentGeometry() {
  const b = new MeshBuilder();
  for (const k of [-1, 1])
    for (const x of [-0.17, 0.17]) b.box(x, 0.365, k * (BASE.end + 0.018), 0.2, 0.016, 0.014, k > 0 ? "#ffb35c" : "#ff4a36");
  return b.build();
}

/** Two bright lamps per bay with gold reflectors above and below them, warm light on the bay's cheeks, and two lamps on the head. */
function lampGeometry() {
  const b = new MeshBuilder();
  const lamp = (x: number, y: number) => {
    for (const k of [-1, 1]) {
      b.add(new CylinderGeometry(0.021, 0.021, 0.012, 14), alongX(x, y, COL_Z + k * 0.058), "#fff4de");
      b.add(new CylinderGeometry(0.034, 0.034, 0.008, 14), alongX(x - 0.004, y, COL_Z + k * 0.058), "#e9b565");
    }
  };
  const z0 = COL.z0 + 0.012, z1 = COL.z1 - 0.012;
  for (const y of BAYS) {
    lamp(0.036, y);
    for (const [a, z, c] of [[0.028, 0.062, "#c99346"], [0.062, 0.118, "#6e4d22"], [-0.045, -0.026, "#c99346"]] as const) b.quad([0.011, y + a, z1], [0.011, y + a, z0], [0.011, y + z, z0], [0.011, y + z, z1], c);
    for (const k of [-1, 1]) {
      const z = k < 0 ? COL.z0 + 0.002 : COL.z1 - 0.002;
      const p: [number, number, number][] = [[0.01, y - 0.05, z], [0.075, y - 0.07, z], [0.075, y + 0.09, z], [0.01, y + 0.07, z]];
      b.quad(p[k < 0 ? 0 : 1], p[k < 0 ? 1 : 0], p[k < 0 ? 2 : 3], p[k < 0 ? 3 : 2], "#8d6530");
    }
  }
  lamp(0.03, HEAD);
  return b.build();
}

/** The light the lamps throw at the row: soft fans, bright at the lamp and gone at the foliage. Additive, so black is nothing. */
function beamGeometry() {
  const b = new MeshBuilder();
  // Stepped along its length so the falloff is a curve; a straight fade looks flat and ends in an edge.
  const N = 5;
  const x = (i: number) => 0.03 + (i / N) * 0.6;
  for (const y of [...BAYS, HEAD])
    for (const k of [-1, 1]) {
      const z = (i: number) => COL_Z + k * (0.058 + (i / N) * 0.19);
      const h = (i: number) => 0.05 + (i / N) * 0.2;
      for (let i = 0; i < N; i++) b.quad([x(i), y - h(i), z(i)], [x(i + 1), y - h(i + 1), z(i + 1)], [x(i + 1), y + h(i + 1), z(i + 1)], [x(i), y + h(i), z(i)], "#ffe9c0");
    }
  const g = b.build();
  const p = g.attributes.position, c = g.attributes.color;
  for (let i = 0; i < p.count; i++) {
    const f = Math.pow(1 - Math.min(1, (p.getX(i) - 0.03) / 0.6), 2.6);
    c.setXYZ(i, c.getX(i) * f, c.getY(i) * f, c.getZ(i) * f);
  }
  return g;
}

const tmp = new Object3D();
const col = new Color();
const PARTS = ["base", "baseLine", "mast", "lamps", "beam"] as const;

export function ScoutBots({ ids }: { ids: string[] }) {
  const refs = useRef<Partial<Record<(typeof PARTS)[number], InstancedMesh | null>>>({});
  const boxes = useRef<(Group | null)[]>([]);
  const pos = useRef<number[]>(ids.map(() => 0));
  const dark = isDark();
  const geo = useMemo(
    () => ({ base: baseGeometry(), baseLine: accentGeometry(), mast: mastGeometry(), lamps: lampGeometry(), beam: beamGeometry() }),
    [],
  );
  useEffect(() => () => Object.values(geo).forEach((g) => g.dispose()), [geo]);
  const paths = useMemo(
    () =>
      ids.map((id) => {
        const rows = twin().sim.cv[id].rows;
        return rows.slice(0, -1).map((r, i) => ({ x: (r.x + rows[i + 1].x) / 2, z0: Math.min(r.z0, r.z1) + 0.6, z1: Math.max(r.z0, r.z1) - 0.6 }));
      }),
    [ids],
  );
  useFrame(({ clock }, dt) => {
    const r = refs.current;
    if (!r.base || !r.baseLine || !r.mast || !r.lamps || !r.beam) return;
    const sim = twin().sim;
    for (let b = 0; b < ids.length; b++) {
      const c = sim.cv[ids[b]];
      const aisles = paths[b];
      if (!c || !aisles.length) continue;
      const target = c.scan + c.scanDir * 0.0065 * Math.min(1, (clockNow() - sim.lastTickAt) / 1000);
      pos.current[b] += (target - pos.current[b]) * Math.min(1, dt * 4);
      const f = Math.max(0, Math.min(0.9999, pos.current[b])) * aisles.length;
      const i = Math.floor(f);
      const a = aisles[i];
      // One aisle pass: drive down scanning one side, turn the mast 180° on the
      // fixed base, drive back scanning the other side, then move to the next aisle.
      const t = f - i;
      const out = seg(t, 0.04, 0.46);
      const turn = seg(t, 0.46, 0.54);
      const back = seg(t, 0.54, 0.96);
      const z = a.z0 + (a.z1 - a.z0) * (out - back);
      const p = (scoutBotPos[`CAM-${ids[b]}`] ??= [0, 0]);
      p[0] = a.x;
      p[1] = z;
      boxes.current[b]?.position.set(a.x, 0, z);
      tmp.position.set(a.x, 0, z);
      tmp.rotation.set(0, 0, 0);
      tmp.updateMatrix();
      r.base.setMatrixAt(b, tmp.matrix);
      r.baseLine.setMatrixAt(b, tmp.matrix);
      tmp.rotation.y = turn * Math.PI;
      tmp.updateMatrix();
      r.mast.setMatrixAt(b, tmp.matrix);
      r.lamps.setMatrixAt(b, tmp.matrix);
      r.beam.setMatrixAt(b, tmp.matrix);
      // Lamps work while it reads a row and idle while it turns or changes path.
      const scanning = (out > 0 && out < 1) || (back > 0 && back < 1);
      const k = scanning ? 0.85 + Math.sin(clock.elapsedTime * 6 + b) * 0.15 : 0.22;
      r.lamps.setColorAt(b, col.setScalar(k));
      r.beam.setColorAt(b, col.setScalar(scanning ? k : 0));
    }
    for (const n of PARTS) r[n]!.instanceMatrix.needsUpdate = true;
    r.lamps.instanceColor!.needsUpdate = true;
    r.beam.instanceColor!.needsUpdate = true;
  });
  const set = (n: (typeof PARTS)[number]) => (m: InstancedMesh | null) => {
    refs.current[n] = m;
  };
  const n = ids.length;
  // The faces we see are turned away from the key light: a little fill keeps the form readable between dark rows.
  const fill = { emissive: "#5c6167", emissiveIntensity: dark ? 0.09 : 0.06 };
  // Always drawn (never culled): the bots roam the whole zone, and there are five small draws in all.
  return (
    <group userData={{ dynamic: true }}>
      {ids.map((id, i) => (
        <Pickable key={id} id={`CAM-${id}`}>
          <group ref={(g) => { boxes.current[i] = g; }}>
            <mesh position={[0, 1.85, 0]} visible={false}>
              <boxGeometry args={[0.84, 3.7, 1.56]} />
            </mesh>
          </group>
        </Pickable>
      ))}
      <instancedMesh ref={set("base")} args={[geo.base, undefined, n]} frustumCulled={false} castShadow receiveShadow raycast={noRaycast}>
        <meshStandardMaterial {...surf("paint")} vertexColors roughness={0.55} envMapIntensity={0.9} {...fill} />
      </instancedMesh>
      <instancedMesh ref={set("mast")} args={[geo.mast, undefined, n]} frustumCulled={false} castShadow raycast={noRaycast}>
        <meshStandardMaterial {...surf("paint")} vertexColors roughness={0.55} envMapIntensity={0.9} {...fill} />
      </instancedMesh>
      <instancedMesh ref={set("baseLine")} args={[geo.baseLine, undefined, n]} frustumCulled={false} raycast={noRaycast}>
        <meshBasicMaterial vertexColors toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={set("lamps")} args={[geo.lamps, undefined, n]} frustumCulled={false} raycast={noRaycast}>
        <meshBasicMaterial vertexColors toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={set("beam")} args={[geo.beam, undefined, n]} frustumCulled={false} raycast={noRaycast} visible={dark}>
        <meshBasicMaterial vertexColors transparent opacity={0.26} blending={dark ? AdditiveBlending : NormalBlending} depthWrite={false} side={DoubleSide} forceSinglePass toneMapped={false} />
      </instancedMesh>
    </group>
  );
}

const seg = (t: number, lo: number, hi: number) => Math.max(0, Math.min(1, (t - lo) / (hi - lo)));
