import { Matrix4, TorusGeometry } from "three";
import { isDark, shade, shadeLight } from "@/lib/theme";
import { rowX, PLANT_SPACING, PLANTS_PER_ROW, ROW_Z0, ROWS_PER_COMPARTMENT } from "@/sim/cv";
import { COMPARTMENTS, STATIONS, ZONE_BY_ID } from "@/sim/layout";
import { GlassBuilder, PANE } from "./glass";
import { MeshBuilder } from "./mesh-builder";

/**
 * The glasshouse as it is really built: a Venlo house. Twelve narrow roofs run
 * down the zone with a gutter between each pair; light trellis girders cross
 * under them every 4 m and carry everything that hangs: screens, lights, fans,
 * the crop wires. All of it is worked out here once and merged by material.
 */
const [X0, Z0, X1, Z1] = ZONE_BY_ID.GH.bounds;
const SPANS = 12;
export const SPAN = (X1 - X0) / SPANS;
export const EAVE = 4.2;
export const RIDGE = 5.05;
const BAY = 4;
/** Glazing bar spacing along the roof, and on the walls (four to a span). */
const PANE_W = 28 / 25;
const WALL_W = SPAN / 4;
const SLOPE = Math.hypot(SPAN / 2, RIDGE - EAVE);
export const PITCH = Math.atan2(RIDGE - EAVE, SPAN / 2);
/** Roof vents: two panes long, hinged at the ridge, alternating sides. */
export const VENT = { len: PANE_W * 2, deep: 1.05 };
const DADO = 0.36;
const DOOR = { half: 1.35, h: 2.7 };
const DOORS = COMPARTMENTS.map((c) => STATIONS[c.id].door[0]);
/** Partitions stand under the gutters nearest the gap between compartments. */
const PARTITIONS = [X0 + SPAN * 4, X0 + SPAN * 8];
export const WIRE_Y = 3.6;
const TRUSS = { top: 4.14, foot: 3.84 };
const ROW_A = ROW_Z0 - 0.6;
const ROW_B = ROW_Z0 + (PLANTS_PER_ROW - 1) * PLANT_SPACING + 0.6;
export const ROWS = COMPARTMENTS.flatMap((c) =>
  Array.from({ length: ROWS_PER_COMPARTMENT }, (_, i) => ({ comp: c.id, i, x: rowX(c.bounds[0], i) })),
);
const GAUGE = 0.39;

export const bays = Array.from({ length: 7 }, (_, i) => Z0 + i * BAY);
const inner = bays.slice(1); // girders between the two gables

export interface VentSpot {
  comp: string;
  x: number;
  z: number;
  side: 1 | -1;
}
/** Every span has vents on both slopes, staggered so neighbours never sit opposite each other. */
export const VENTS: VentSpot[] = Array.from({ length: SPANS }, (_, s) =>
  ([1, -1] as const).flatMap((side) =>
    [2, 8, 14, 20].map((k) => ({
      comp: COMPARTMENTS[Math.min(2, Math.floor(s / 4))].id,
      x: X0 + SPAN * (s + 0.5),
      z: Z0 + (k + (side > 0 ? 0 : 3)) * PANE_W,
      side,
    })),
  ),
).flat();

/** Colours are read at mount: the world remounts when the theme changes. */
function palette() {
  const dark = isDark();
  return {
    alu: shadeLight("#e4e9ed", 0.2),
    steel: shadeLight("#d3d9de", 0.32),
    dim: dark ? "#59636e" : "#a9b3bc",
    pipe: shadeLight("#dde2e6", 0.3),
    white: shadeLight("#f6f7f6", 0.28),
    pvc: dark ? "#9aa2a9" : "#a4adb5",
    dark: dark ? "#23272c" : "#3a4149",
    hose: "#1d2024",
    concrete: shade("#d3d7da", 0.62, "#30363d"),
    curb: shade("#c5cacd", 0.5, "#3b424a"),
    wire: dark ? "#8a959f" : "#99a5b0",
  };
}

/** Marks how much of a mesh stands on the ground. What hangs overhead comes after it, so hiding the house is a shorter draw range. */
function lowFirst(b: MeshBuilder, low: number) {
  const g = b.build();
  g.userData.low = low;
  return g;
}

/** Panes of the roof (with the vent openings left out), the walls, gables, partitions and doors. */
export function envelopeGlass() {
  const g = new GlassBuilder();
  const sin = Math.sin(PITCH), cos = Math.cos(PITCH);
  for (let s = 0; s < SPANS; s++) {
    const xr = X0 + SPAN * (s + 0.5);
    for (const side of [1, -1] as const) {
      // u runs along the house, v down the slope from the ridge.
      const strip = (z0: number, z1: number, v0: number, v1: number) => {
        const at = (z: number, v: number): [number, number, number] => [xr + side * v * cos, RIDGE - v * sin, z];
        g.sheet([at(z0, v0), at(z1, v0), at(z1, v1), at(z0, v1)], [[z0 - Z0, v0], [z1 - Z0, v0], [z1 - Z0, v1], [z0 - Z0, v1]], [PANE_W, SLOPE], PANE.roof);
      };
      strip(Z0, Z1, VENT.deep, SLOPE);
      let z = Z0;
      for (const v of VENTS.filter((v) => v.x === xr && v.side === side)) {
        strip(z, v.z, 0, VENT.deep);
        z = v.z + VENT.len;
      }
      strip(z, Z1, 0, VENT.deep);
    }
    // Gables: bars line up with the wall below.
    for (const z of [Z0, Z1]) {
      const xa = X0 + SPAN * s, xb = xa + SPAN;
      g.sheet([[xa, EAVE, z], [xb, EAVE, z], [xr, RIDGE, z]], [[xa - X0, EAVE], [xb - X0, EAVE], [xr - X0, RIDGE]], [WALL_W, 50], PANE.wall);
    }
  }
  const grid: [number, number] = [WALL_W, 1.92];
  let x = X0;
  for (const d of DOORS) {
    g.wall(x, Z0, d - DOOR.half, Z0, DADO, EAVE, grid, x - X0);
    g.wall(d - DOOR.half, Z0, d + DOOR.half, Z0, DOOR.h, EAVE, [WALL_W, 50], d - DOOR.half - X0);
    // Two leaves, slid open to either side on the rail outside.
    for (const k of [-1, 1]) g.wall(d + k * DOOR.half, Z0 - 0.1, d + k * DOOR.half * 2, Z0 - 0.1, 0.5, DOOR.h - 0.06, [50, 50], 7);
    x = d + DOOR.half;
  }
  g.wall(x, Z0, X1, Z0, DADO, EAVE, grid, x - X0);
  g.wall(X0, Z1, X1, Z1, DADO, EAVE, grid);
  for (const wx of [X0, X1]) g.wall(wx, Z0, wx, Z1, DADO, EAVE, [1, 1.92]);
  for (const wx of PARTITIONS) g.wall(wx, Z0, wx, Z1, 0.2, EAVE, [2, 1.92]);
  return g.build();
}

/** One vent light: hinged along z at the origin, running out along +x. Its rim is real metal, so an open vent shows its edge. */
export function ventGlass() {
  const { len, deep } = VENT;
  return new GlassBuilder().sheet([[0, 0, 0], [0, 0, len], [deep, 0, len], [deep, 0, 0]], [[0, 0], [len, 0], [len, deep], [0, deep]], [PANE_W, 50], PANE.roof).build();
}
export function ventFrame() {
  const p = palette();
  const { len, deep } = VENT;
  const b = new MeshBuilder();
  for (const z of [0.02, len - 0.02]) b.box(deep / 2, -0.012, z, deep, 0.028, 0.026, p.alu);
  b.box(deep - 0.02, -0.015, len / 2, 0.04, 0.035, len, p.alu);
  // Push rods of the opening gear.
  for (const z of [len * 0.3, len * 0.7]) b.rod([deep * 0.8, 0, z], [deep * 0.42, -0.42, z], 0.011, p.steel, 4);
  return b.build();
}

/** One screen cloth: 1 m of travel along z (scaled by how far it is drawn), one compartment wide. */
export function screenCloth() {
  const w = SPAN * 4 - 0.5;
  return new GlassBuilder().sheet([[0, 0, 0], [w, 0, 0], [w, 0, 1], [0, 0, 1]], [[0, 0], [w, 0], [w, 1], [0, 1]], [50, 50], PANE.cloth).build();
}
export const SCREENS = COMPARTMENTS.flatMap((c, i) => bays.map((z) => ({ comp: c.id, x: X0 + SPAN * 4 * i + 0.25, z: z + 0.12 })));
export const SCREEN_Y = TRUSS.top + 0.03;
export const SCREEN_TRAVEL = BAY - 0.3;

const lampX = COMPARTMENTS.flatMap((_, i) => [0, 1, 2, 3].map((k) => X0 + SPAN * (4 * i + k + 0.5)));
const LAMP = { w: 3.1, y: TRUSS.foot - 0.13 };

/** Everything overhead: gutters, ridges, girders. Its own mesh, because it steps back while the camera is inside. */
export function roofGeometry() {
  const p = palette();
  const b = new MeshBuilder();
  // Gutters: a wide V channel with rolled lips. Ridges: a slim capped bar.
  const gutter: [number, number][] = [[-0.085, 0.05], [-0.075, 0.05], [-0.025, -0.035], [0.025, -0.035], [0.075, 0.05], [0.085, 0.05], [0.035, -0.06], [-0.035, -0.06]];
  const ridge: [number, number][] = [[-0.022, -0.03], [0.022, -0.03], [0.034, 0.01], [0, 0.032], [-0.034, 0.01]];
  for (let s = 0; s <= SPANS; s++) b.profileZ(gutter, X0 + SPAN * s, EAVE, Z0 - 0.08, Z1 + 0.08, p.alu);
  for (let s = 0; s < SPANS; s++) {
    const xr = X0 + SPAN * (s + 0.5);
    b.profileZ(ridge, xr, RIDGE, Z0 - 0.05, Z1 + 0.05, p.alu);
    for (const z of [Z0, Z1]) for (const k of [-1, 1]) b.rod([xr + k * SPAN * 0.5, EAVE + 0.02, z], [xr, RIDGE, z], 0.032, p.alu, 4);
  }
  const mid = (X0 + X1) / 2;
  for (const z of inner) {
    // Trellis girder: two slim chords and a zigzag web.
    b.box(mid, TRUSS.top - 0.035, z, X1 - X0, 0.035, 0.04, p.steel);
    b.box(mid, TRUSS.foot, z, X1 - X0, 0.035, 0.04, p.steel);
    const step = SPAN / 8;
    for (let k = 0; k < SPANS * 8; k++) {
      const xa = X0 + k * step;
      const up = k % 2 === 0;
      b.rod([xa, up ? TRUSS.foot + 0.02 : TRUSS.top - 0.02, z], [xa + step, up ? TRUSS.top - 0.02 : TRUSS.foot + 0.02, z], 0.009, p.steel, 3);
    }
  }
  // Folded screen packs: a white roll on top of each girder.
  for (const s of SCREENS) b.box(s.x + SPAN * 2 - 0.25, SCREEN_Y - 0.03, s.z - 0.06, SPAN * 4 - 0.5, 0.045, 0.08, p.white);
  return b.build();
}

/** Aluminium and steel at eye level: posts, wall frames, doors. */
export function frameGeometry() {
  const p = palette();
  const b = new MeshBuilder();
  // Eave beams and wall posts.
  for (const z of [Z0, Z1]) {
    b.box((X0 + X1) / 2, EAVE - 0.13, z, X1 - X0, 0.09, 0.06, p.alu);
    for (let s = 0; s <= SPANS; s++) b.box(X0 + SPAN * s, 0.05, z, s % SPANS ? 0.08 : 0.12, EAVE - 0.1, 0.1, p.alu);
  }
  for (const x of [X0, X1]) {
    for (const z of inner) b.box(x, 0.05, z, 0.1, EAVE - 0.1, 0.08, p.alu);
    b.box(x, DADO, (Z0 + Z1) / 2, 0.09, 0.05, Z1 - Z0, p.alu);
    // Wind bracing in the end bays.
    for (const z of [Z0, Z1 - BAY]) {
      const xi = x === X0 ? x + 0.06 : x - 0.06;
      b.rod([xi, 0.4, z], [xi, 4.05, z + BAY], 0.012, p.steel, 4);
      b.rod([xi, 4.05, z], [xi, 0.4, z + BAY], 0.012, p.steel, 4);
    }
  }
  // Inside posts: along the partitions, and one line down the middle of each compartment, standing in a crop row.
  const mid = COMPARTMENTS.map((c) => rowX(c.bounds[0], 5));
  for (const z of inner) {
    for (const x of [...PARTITIONS, ...mid]) {
      b.box(x, 0.12, z, 0.075, TRUSS.top - 0.12, 0.075, p.steel);
      b.box(x, 0.1, z, 0.2, 0.02, 0.2, p.steel);
    }
  }
  for (const x of PARTITIONS) b.box(x, 2.0, (Z0 + Z1) / 2, 0.05, 0.045, Z1 - Z0, p.alu);
  // Doors: a rail on brackets, two framed leaves standing open, jambs.
  for (const d of DOORS) {
    const h = DOOR.half;
    b.box(d, DOOR.h + 0.04, Z0 - 0.1, h * 4 + 0.2, 0.09, 0.07, p.alu);
    for (const k of [-1, 1]) {
      b.box(d + k * (h + 0.03), 0.05, Z0, 0.09, DOOR.h + 0.06, 0.12, p.alu);
      const c = d + k * h * 1.5;
      b.box(c, 0.08, Z0 - 0.1, h - 0.02, 0.42, 0.045, p.alu); // kick plate
      b.box(c, DOOR.h - 0.08, Z0 - 0.1, h - 0.02, 0.07, 0.05, p.alu);
      b.box(c, 1.5, Z0 - 0.1, h - 0.02, 0.05, 0.05, p.alu);
      for (const j of [-1, 1]) {
        b.box(c + (j * (h - 0.08)) / 2, 0.08, Z0 - 0.1, 0.065, DOOR.h - 0.1, 0.055, p.alu);
        b.rod([c + j * h * 0.32, DOOR.h - 0.02, Z0 - 0.14], [c + j * h * 0.32, DOOR.h + 0.08, Z0 - 0.14], 0.035, p.dark, 6);
      }
      b.rod([d + k * (h + 0.14), 0.95, Z0 - 0.17], [d + k * (h + 0.14), 1.4, Z0 - 0.17], 0.016, p.dark, 5);
    }
    b.box(d, DOOR.h, Z0, h * 2, 0.06, 0.1, p.alu);
  }
  return b.build();
}

/** Heating: two rails a path that double as the trolley track, looped at the front, on a flow and return header at the back. */
export function pipeGeometry() {
  const p = palette();
  const b = new MeshBuilder();
  const y = 0.14, r = 0.0255;
  const za = ROW_A - 0.02, zb = ROW_B + 0.35;
  const bend = (cx: number) => b.add(new TorusGeometry(GAUGE, r, 6, 8, Math.PI), new Matrix4().makeRotationX(-Math.PI / 2).setPosition(cx, y, za), p.pipe);
  for (const c of COMPARTMENTS) {
    const xs = ROWS.filter((q) => q.comp === c.id).map((q) => q.x);
    for (let i = 0; i <= xs.length; i++) {
      const cx = i < xs.length ? xs[i] - 0.81 : xs[i - 1] + 0.81;
      for (const k of [-1, 1]) {
        // The outer aisles are half width: one rail each.
        if ((i === 0 && k < 0) || (i === xs.length && k > 0)) continue;
        const x = cx + k * GAUGE;
        b.rod([x, y, za], [x, y, zb], r, p.pipe, 7);
        b.path([[x, y, zb], [x, k < 0 ? 0.42 : 0.62, zb + 0.06]], r, p.pipe, 5);
      }
      if (i > 0 && i < xs.length) bend(cx);
    }
    const xa = xs[0] - 0.6, xe = xs[xs.length - 1] + 0.6;
    for (const hy of [0.42, 0.62]) b.rod([xa, hy, zb + 0.06], [xe, hy, zb + 0.06], 0.055, p.pipe, 8, true);
  }
  const low = b.count;
  // Risers to the main under the gutter.
  for (const c of COMPARTMENTS) {
    const xa = rowX(c.bounds[0], 0) - 0.6;
    b.path([[xa, 0.62, zb + 0.06], [xa, 3.5, zb + 0.06], [xa, 3.5, 31.8]], 0.04, p.pipe, 6);
  }
  return lowFirst(b, low);
}

/** Painted, moulded and concrete parts that sit on the ground or hang from the girders. */
export function fittingsGeometry() {
  const p = palette();
  const b = new MeshBuilder();
  // Low concrete dado with a sloped cap, open at the doors.
  const dado = (xa: number, xb: number, z: number) => {
    b.box((xa + xb) / 2, 0.03, z, xb - xa, DADO - 0.03, 0.16, p.curb, 0.03);
  };
  let x = X0 - 0.08;
  for (const d of DOORS) {
    dado(x, d - DOOR.half - 0.06, Z0);
    x = d + DOOR.half + 0.06;
  }
  dado(x, X1 + 0.08, Z0);
  dado(X0 - 0.08, X1 + 0.08, Z1);
  for (const wx of [X0, X1]) b.box(wx, 0.03, (Z0 + Z1) / 2, 0.16, DADO - 0.03, Z1 - Z0, p.curb, 0.03);
  for (const wx of PARTITIONS) b.box(wx, 0.03, (Z0 + Z1) / 2, 0.16, 0.17, Z1 - Z0, p.curb, 0.03);
  for (const c of COMPARTMENTS) for (const z of inner) b.box(rowX(c.bounds[0], 5), 0.04, z, 0.26, 0.07, 0.26, p.curb, 0.02);

  COMPARTMENTS.forEach((c, i) => {
    const xs = ROWS.filter((q) => q.comp === c.id).map((q) => q.x);
    const xa = xs[0] - 0.4, xe = xs[xs.length - 1] + 0.4;
    // Drain collector across the row ends, with a drop from every gutter.
    b.rod([xa, 0.15, ROW_A + 0.22], [xe, 0.15, ROW_A + 0.22], 0.05, p.pvc, 8, true);
    for (const rx of xs) {
      b.rod([rx, 0.47, ROW_A + 0.07], [rx, 0.17, ROW_A + 0.2], 0.026, p.pvc, 6);
      // CO₂ sleeve: a slim lay-flat tube hung under the gutter.
      b.rod([rx, 0.31, ROW_A + 0.45], [rx, 0.31, ROW_B - 0.1], 0.06, p.white, 7, true);
    }
    // Climate computer and valve set by the partition, at the head of the path.
    const px = X0 + SPAN * 4 * i + 0.42;
    b.box(px, 0.5, 5.7, 0.28, 1.25, 0.8, p.white, 0.03);
    b.box(px, 0.06, 5.7, 0.2, 0.46, 0.6, p.dark);
    b.box(px + 0.145, 0.62, 5.7, 0.012, 0.75, 0.68, p.steel);
    for (let k = 0; k < 4; k++) {
      const z = 6.55 + k * 0.2;
      b.rod([px, 0.5, z], [px, 1.05, z], 0.03, p.pvc, 6);
      b.box(px, 0.72, z, 0.1, 0.1, 0.1, p.dark, 0.02);
      b.rod([px, 0.82, z], [px, 0.9, z], 0.045, p.hose, 8, true);
    }
    b.rod([px, 0.5, 6.4], [px, 0.5, 7.3], 0.045, p.pvc, 7, true);
    b.rod([px, 1.05, 6.4], [px, 1.05, 7.3], 0.045, p.pvc, 7, true);
  });
  const low = b.count;
  COMPARTMENTS.forEach((c, i) => {
    // Climate box: a white aspirated housing on a chain over the third path.
    const cx = rowX(c.bounds[0], 6) + 0.81;
    b.box(cx, 2.9, 17.6, 0.26, 0.34, 0.2, p.white, 0.03);
    b.box(cx, 2.86, 17.6, 0.18, 0.04, 0.13, p.dark);
    b.rod([cx, 3.24, 17.6], [cx, TRUSS.foot, 17.6], 0.006, p.dark, 3);
    // The feed main, from the valve set up to the girders.
    const px = X0 + SPAN * 4 * i + 0.42;
    b.path([[px, 1.05, 7.2], [px, 3.95, 7.2], [px + 0.3, 3.95, 8]], 0.035, p.pvc, 6);
  });
  // Lamp housings, slung under the girders so they hide nothing the girder doesn't.
  for (const z of inner)
    for (const lx of lampX) {
      b.box(lx, LAMP.y + 0.035, z, LAMP.w, 0.045, 0.09, p.dim);
      b.box(lx, LAMP.y + 0.085, z, 0.3, 0.05, 0.07, p.dark);
    }
  // Fan housings.
  for (const f of FANS) {
    const n = 14, r = 0.27;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2, e = ((k + 1) / n) * Math.PI * 2;
      const at = (g: number, q: number, z: number): [number, number, number] => [f.x + Math.cos(g) * q, f.y + Math.sin(g) * q, f.z + z];
      b.quad(at(a, r, 0.13), at(a, r, -0.13), at(e, r, -0.13), at(e, r, 0.13), p.white);
      b.quad(at(e, r - 0.02, 0.13), at(e, r - 0.02, -0.13), at(a, r - 0.02, -0.13), at(a, r - 0.02, 0.13), p.dark);
      for (const z of [-0.13, 0.13]) b.rod(at(a, r, z), at(e, r, z), 0.014, p.white, 4);
    }
    for (const g of [0, 1, 2]) {
      const a = (g / 3) * Math.PI * 2 + Math.PI / 2;
      b.rod([f.x, f.y, f.z - 0.13], [f.x + Math.cos(a) * r, f.y + Math.sin(a) * r, f.z - 0.13], 0.009, p.dark, 3);
    }
    b.rod([f.x, f.y, f.z - 0.12], [f.x, f.y, f.z + 0.06], 0.06, p.dark, 8, true);
    b.rod([f.x, f.y + r, f.z], [f.x, TRUSS.foot, f.z], 0.012, p.steel, 4);
  }
  return lowFirst(b, low);
}

/** Air circulation fans, hung in front of a girder over the paths. */
export const FANS = COMPARTMENTS.flatMap((c) =>
  [2, 7].flatMap((row, k) => [8.3, 20.3].map((z) => ({ x: rowX(c.bounds[0], row) + 0.81, y: TRUSS.foot - 0.34, z: z + k * 4 }))),
);
export function fanBlades() {
  const p = palette();
  const b = new MeshBuilder();
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    const at = (r: number, w: number, z: number): [number, number, number] => [c * r - s * w, s * r + c * w, z];
    b.quad(at(0.05, -0.04, 0.03), at(0.24, -0.075, 0.04), at(0.24, 0.075, -0.04), at(0.05, 0.04, -0.03), p.dim);
  }
  return b.build();
}

/** Lamp strips and cabinet screens: the only things in the house that glow. */
export function glowGeometry() {
  const dark = isDark();
  const b = new MeshBuilder();
  const lamp = dark ? "#fff0d6" : "#ffffff";
  COMPARTMENTS.forEach((_, i) => {
    const px = X0 + SPAN * 4 * i + 0.42 + 0.153;
    b.box(px, 1.32, 5.7, 0.006, 0.24, 0.4, dark ? "#3f6d8f" : "#2c4c66");
  });
  const low = b.count;
  for (const z of inner)
    for (const lx of lampX) b.box(lx, LAMP.y, z, LAMP.w - 0.12, 0.035, 0.075, lamp);
  return lowFirst(b, low);
}

/** Hanging crop gutters: a white folded trough with a drain channel each side of the slab. */
export function cropGutters() {
  const p = palette();
  const b = new MeshBuilder();
  const shape: [number, number][] = [[-0.06, -0.09], [0.06, -0.09], [0.075, -0.055], [0.15, -0.035], [0.165, 0.02], [0.15, 0.02], [0.13, -0.015], [0.1, 0], [-0.1, 0], [-0.13, -0.015], [-0.15, 0.02], [-0.165, 0.02], [-0.15, -0.035], [-0.075, -0.055]];
  for (const r of ROWS) {
    b.profileZ(shape, r.x, 0.56, ROW_A, ROW_B, p.white);
    for (const z of [ROW_A, ROW_B]) b.box(r.x, 0.47, z, 0.29, 0.1, 0.012, p.white);
  }
  return b.build();
}

/** Small parts that only show up close: wires, trestles, clips, drip lines. */
export function detailGeometry() {
  const p = palette();
  const b = new MeshBuilder();
  for (const r of ROWS) {
    const x = r.x;
    // Drip line and its tail down to the sub-main.
    b.path([[x + 0.075, 0.645, ROW_B - 0.2], [x + 0.075, 0.645, ROW_A + 0.12], [x + 0.12, 0.6, ROW_A - 0.02], [x + 0.12, 0.24, ROW_A + 0.02]], 0.009, p.hose, 5);
    // Gutter trestles and hanging rods.
    for (let z = ROW_A + 0.5; z < ROW_B; z += 2.25) {
      for (const k of [-1, 1]) b.rod([x + k * 0.17, 0.065, z], [x + k * 0.1, 0.5, z], 0.011, p.steel, 4);
      b.rod([x - 0.13, 0.3, z], [x + 0.13, 0.3, z], 0.009, p.steel, 4);
    }
  }
  for (const c of COMPARTMENTS) {
    const xs = ROWS.filter((q) => q.comp === c.id).map((q) => q.x);
    // Irrigation sub-main under the gutter ends.
    b.rod([xs[0] - 0.3, 0.24, ROW_A + 0.02], [xs[xs.length - 1] + 0.3, 0.24, ROW_A + 0.02], 0.022, p.pvc, 6, true);
    // Rail trestles.
    for (let i = 1; i < xs.length; i++)
      for (let z = ROW_A + 0.4; z < ROW_B; z += 1.6) {
        const cx = xs[i] - 0.81;
        b.box(cx, 0.062, z, GAUGE * 2 + 0.1, 0.012, 0.05, p.steel);
        for (const k of [-1, 1]) b.box(cx + k * GAUGE, 0.07, z, 0.03, 0.05, 0.04, p.steel);
      }
  }
  const low = b.count;
  // Crop wires, ending on a tube slung across the row ends.
  for (const { x } of ROWS) b.rod([x, WIRE_Y, ROW_A - 0.25], [x, WIRE_Y, ROW_B + 0.25], 0.009, p.wire, 4);
  for (const c of COMPARTMENTS) {
    const xs = ROWS.filter((q) => q.comp === c.id).map((q) => q.x);
    for (const z of [ROW_A - 0.25, ROW_B + 0.25]) {
      b.rod([xs[0] - 0.7, WIRE_Y, z], [xs[xs.length - 1] + 0.7, WIRE_Y, z], 0.02, p.steel, 6, true);
      for (const x of [xs[1], xs[5], xs[8]]) b.rod([x, WIRE_Y, z], [x, TRUSS.foot, z < 10 ? 8 : 28], 0.006, p.steel, 3);
    }
  }
  // Gutter brackets at the eaves.
  for (let s = 0; s <= SPANS; s++) for (const z of [Z0, Z1]) b.box(X0 + SPAN * s, EAVE - 0.1, z, 0.2, 0.05, 0.16, p.alu);
  return lowFirst(b, low);
}

/** Spaghetti tube and stake for one plant: looped off the drip line into the block. */
export function dripperGeometry() {
  const p = palette();
  const b = new MeshBuilder();
  b.path([[0.075, 0.645, 0.05], [0.13, 0.76, 0], [0.09, 0.82, -0.09], [0.03, 0.72, -0.03]], 0.0045, p.hose, 3);
  b.rod([0.03, 0.75, -0.03], [0.02, 0.6, -0.02], 0.008, p.dark, 3);
  return b.build();
}

/** Post and gable lines for the far view, where the real members are thinner than a pixel. */
export function outlinePoints() {
  const pts: number[] = [];
  const line = (...v: number[]) => pts.push(...v);
  for (const z of [Z0, Z1]) {
    for (let s = 0; s < SPANS; s++) {
      const xa = X0 + SPAN * s, xr = xa + SPAN / 2, xb = xa + SPAN;
      line(xa, EAVE, z, xr, RIDGE, z, xr, RIDGE, z, xb, EAVE, z);
    }
    line(X0, EAVE, z, X1, EAVE, z);
    for (const x of [X0, ...PARTITIONS, X1]) line(x, 0.05, z, x, EAVE, z);
  }
  for (const x of [X0, ...PARTITIONS, X1]) line(x, EAVE, Z0, x, EAVE, Z1);
  return new Float32Array(pts);
}

/** Flat ground: concrete head paths, and white ground cover between the rows. */
export function floors() {
  const p = palette();
  const path = new MeshBuilder();
  const y = 0.056;
  const flat = (b: MeshBuilder, xa: number, za: number, xb: number, zb: number, h: number, c: string) => b.quad([xa, h, zb], [xb, h, zb], [xb, h, za], [xa, h, za], c);
  flat(path, X0, Z0, X1, 7.25, y, p.concrete);
  flat(path, X0, 30.65, X1, Z1, y, p.concrete);
  const cover = new MeshBuilder();
  COMPARTMENTS.forEach((_, i) => flat(cover, X0 + SPAN * 4 * i + 0.08, 7.25, X0 + SPAN * 4 * (i + 1) - 0.08, 30.65, y + 0.002, shadeLight("#eef0ec", 0.3)));
  return { path: path.build(), cover: cover.build() };
}

