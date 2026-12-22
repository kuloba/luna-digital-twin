import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { AdditiveBlending, BoxGeometry, type BufferGeometry, Color, DoubleSide, type Group, type InstancedMesh, MathUtils, type Mesh, MeshStandardMaterial, NormalBlending, Object3D, PlaneGeometry } from "three";
import { C, isDark } from "@/lib/theme";
import { useTwin } from "@/sim/store";
import { GlowPads, type Pad } from "./glow";
import { archOutline, beaconPole, cabinet, conveyor, Kit, KitMeshes, linkOutline, machinePalette, type Pal, screen } from "./machine-kit";
import { Pickable, StatusLight } from "./primitives";
import { surf } from "./surfaces";

/** Harvest, the processing line, QA and packing. */
const tmp = new Object3D();
const tint = new Color();
const { lerp, smoothstep } = MathUtils;

/* The line -------------------------------------------------------------- */

const LINE_Z = -21;
const X0 = 3.4;
const X1 = 57;
const BELT = 0.86;
/** Where product changes: into punnets, lidded and sealed, packed into cases. The machine there hides the swap. */
const FILL_X = 47.3, SEAL_X = 50.5, CASE_X = 54;
/** Graded out: flagged heads leave sideways here, onto the reject lane. */
const QA_IN = 21, REJECT_X = 34.6;

/* Harvest cells -------------------------------------------------------- */

const CELLS = [
  { id: "HRV-01", x: 7, z: -14 },
  { id: "HRV-02", x: 15, z: -14 },
];
/** Cell-local layout: the arm, where the gutter presents a head, where it is set down. */
const ARM: [number, number] = [0.1, 0.4];
const PICK: [number, number] = [-1.15, -0.35];
const PLACE: [number, number] = [1.25, -0.35];
const PITCH = 0.44;
const CYCLE = 3.4;

/* Building the hall ---------------------------------------------------- */

/** An enclosed machine over the line: legs, skirt, posts, roof, glazed doors on the side facing the default view. */
function enclosure(k: Kit, c: Pal, l: number, d: number, h: number, { roof = 0.3, skirt = 0.62, doors = 2 } = {}) {
  for (const x of [-l / 2 + 0.12, l / 2 - 0.12]) for (const z of [-d / 2 + 0.12, d / 2 - 0.12]) k.cyl("metal", c.steelDark, 0.05, 0.16, x, 0.1, z, "y", 8);
  k.box("paint", c.body, l, skirt - 0.16, d, 0, 0.16, 0, { r: 0.035 });
  for (let i = 0; i < doors; i++) {
    const w = l / doors;
    k.box("paint", c.panel, w - 0.1, skirt - 0.28, 0.02, -l / 2 + (i + 0.5) * w, 0.22, -d / 2 - 0.008, { r: 0.008 });
  }
  for (const x of [-l / 2 + 0.06, l / 2 - 0.06]) for (const z of [-d / 2 + 0.06, d / 2 - 0.06]) k.box("paint", c.body, 0.12, h - roof - skirt + 0.04, 0.12, x, skirt - 0.02, z, { r: 0.03 });
  k.box("paint", c.body, l, roof, d, 0, h - roof, 0, { r: 0.07 });
  k.box("paint", c.trim, l - 0.2, 0.015, d - 0.2, 0, h - 0.004, 0, { r: 0 });
  // Back is solid; front doors are framed glass with pull handles.
  k.box("paint", c.panel, l - 0.2, h - roof - skirt, 0.05, 0, skirt, d / 2 - 0.05, { r: 0.01 });
  const y0 = skirt + 0.02, gh = h - roof - skirt - 0.04, w = (l - 0.24) / doors;
  for (let i = 0; i < doors; i++) {
    const x = -l / 2 + 0.12 + (i + 0.5) * w, z = -d / 2 + 0.03;
    for (const s of [-1, 1]) k.box("metal", c.steel, 0.045, gh, 0.035, x + s * (w / 2 - 0.03), y0, z, { r: 0.01 });
    for (const y of [y0, y0 + gh - 0.045]) k.box("metal", c.steel, w - 0.04, 0.045, 0.035, x, y, z, { r: 0.01 });
    k.box("glass", c.glass, w - 0.08, gh - 0.08, 0.01, x, y0 + 0.04, z, { r: 0, a: 0.13 });
    k.cyl("metal", c.steel, 0.014, 0.26, x + (i % 2 ? -1 : 1) * (w / 2 - 0.1), y0 + gh * 0.5, z - 0.06, "y", 6);
  }
  // Belt openings: a panel over the product and a strip curtain.
  for (const s of [-1, 1]) {
    const x = s * (l / 2 - 0.04), top = Math.min(1.42, h - roof - 0.1);
    k.box("paint", c.panel, 0.04, h - roof - top, d - 0.2, x, top, 0, { r: 0.01 });
    for (const z of [-1, 1]) k.box("paint", c.panel, 0.04, top - skirt, d / 2 - 0.68, x, skirt, z * (d / 4 + 0.3), { r: 0.01 });
    for (let i = 0; i < 7; i++) k.box("glass", c.label, 0.012, top - 1.02, 0.13, x, 1.02, -0.45 + i * 0.15, { r: 0, a: 0.3 });
  }
}

/** Frame and rubber lip where the belt passes through a room wall. */
function hatch(k: Kit, c: Pal, x: number) {
  k.extrude("metal", c.steel, archOutline(1.5, 1.0, 0.08, 0.09), 0.26, x, 1.05, LINE_Z, { ry: Math.PI / 2 });
  for (let i = 0; i < 8; i++) k.box("glass", c.label, 0.012, 0.3, 0.13, x, 1.15, LINE_Z - 0.52 + i * 0.15, { r: 0, a: 0.26 });
}

function harvest(k: Kit, c: Pal) {
  // Line in-feed hood.
  k.at(3.3, 0, LINE_Z, 0, () => {
    k.extrude("paint", c.body, archOutline(1.5, 1.5, 0.22, 0.1), 0.9, 0, 0.85, 0, { ry: Math.PI / 2 });
    k.box("paint", c.panel, 0.05, 1.3, 1.3, -0.4, 0.15, 0);
  });
  for (const [a, b] of [[3.1, 9.4], [9.46, 15.9], [15.96, 21.9]] as const) k.at(a, 0, LINE_Z, 0, () => conveyor(k, c, b - a, { drip: true }));

  // Core trimmer between the cells: a guarded wheel and an off-cut chute.
  k.at(11.4, 0, LINE_Z, 0, () => {
    for (const x of [-0.6, 0.6]) for (const z of [-0.72, 0.72]) k.box("metal", c.steel, 0.06, 1.75, 0.06, x, 0.05, z);
    k.box("paint", c.body, 1.4, 0.34, 1.6, 0, 1.68, 0, { r: 0.08 });
    k.cyl("paint", c.charcoal, 0.13, 0.4, 0.2, 2.16, 0.1, "y", 14);
    k.box("paint", c.trim, 0.3, 0.24, 0.3, -0.36, 2.02, 0.2, { r: 0.03 });
    k.cyl("metal", c.steel, 0.36, 0.02, 0, 1.3, 0, "y", 26);
    k.cyl("metal", c.steelDark, 0.05, 0.4, 0, 1.5, 0, "y", 10);
    k.box("glass", c.glass, 1.14, 0.56, 0.012, 0, 1.1, -0.74, { r: 0, a: 0.15 });
    k.box("glass", c.glass, 0.012, 0.56, 1.36, 0.6, 1.1, 0, { r: 0, a: 0.12 });
    k.extrude("metal", c.steel, [[-0.1, 0.72], [0.42, 0.4], [0.5, 0.4], [-0.1, 0.8]], 0.8, 0, -0.1, -0.76, { ry: Math.PI / 2 });
    crate(k, c, 0, 0.0, -1.35, 0.42);
  });

  // Tray de-stacker: the AMR drives into the open bay, the lift beside it feeds the cells.
  k.at(5.5, 0, -7.6, 0, () => {
    for (const x of [-1.92, 0.42, 1.92]) for (const z of [-1.0, 1.0]) k.box("paint", c.trim, 0.1, 2.2, 0.1, x, 0.05, z, { r: 0.02 });
    k.box("paint", c.body, 4, 0.24, 2.16, 0, 2.2, 0, { r: 0.06 });
    k.box("paint", c.panel, 0.05, 1.8, 1.9, 0.42, 0.3, 0);
    k.box("paint", c.body, 1.46, 0.5, 1.9, 1.17, 0.12, 0, { r: 0.04 });
    k.box("glass", c.glass, 1.36, 1.5, 0.012, 1.17, 0.66, -1.0, { r: 0, a: 0.13 });
    for (const z of [-0.5, 0.5]) k.box("metal", c.steel, 0.05, 1.9, 0.08, 0.5, 0.3, z);
    for (let i = 0; i < 6; i++) tray(k, c, 1.17, 0.7 + i * 0.22, 0.05);
    k.at(1.98, 1.4, -0.3, Math.PI / 2, () => screen(k, c, 0.44, 0.32, 6));
  });
  // Trays out along the back aisle, then a spur into each cell.
  k.at(6.0, 0, -9.7, 0, () => conveyor(k, c, 8.6, { w: 0.8, y: 0.8, rollers: true }));
  k.at(6.7, 0, -8.7, Math.PI / 2, () => conveyor(k, c, 0.56, { w: 0.8, y: 0.8, rollers: true, motor: false, guides: false }));
  for (const x of [7.6, 9.4, 11.4]) tray(k, c, x, 0.8, -9.7);

  for (const cell of CELLS) k.at(cell.x, 0, cell.z, 0, () => harvestCell(k, c));

  // North side: clean crates, a bagged-waste bin and the line's control cabinets.
  for (const [x, z, n] of [[4.2, -26.4, 6], [5.1, -26.4, 6], [6.0, -26.4, 4], [4.2, -27.2, 5]] as const) for (let i = 0; i < n; i++) crate(k, c, x, 0.14 + i * 0.3, z);
  k.box("cardboard", c.wood, 2.9, 0.13, 1.6, 5.1, 0.02, -26.8);
  k.at(16.6, 0, -24.4, Math.PI, () => {
    cabinet(k, c, 1.6, 1.8, 0.5, 7);
    k.at(1.35, 0, 0, 0, () => cabinet(k, c, 0.9, 1.8, 0.5, 9));
  });
  k.at(11, 0, -26.8, 0, () => bench(k, c, 2.6, 0.8));
  for (let i = 0; i < 3; i++) crate(k, c, 10.2 + i * 0.75, 0.93, -26.8);
}

/** Folding produce crate, open-topped, with a rim and slotted sides. */
function crate(k: Kit, c: Pal, x: number, y: number, z: number, h = 0.28) {
  k.box("plastic", c.crate, 0.72, h * 0.8, 0.52, x, y, z, { r: 0.02 });
  k.box("plastic", c.crate, 0.77, 0.045, 0.57, x, y + h - 0.045, z, { r: 0.015 });
  k.box("plastic", c.charcoal, 0.69, 0.01, 0.49, x, y + h - 0.008, z, { r: 0 });
  for (const e of [-0.18, 0.18]) k.box("plastic", c.charcoal, 0.24, h * 0.26, 0.01, x + e, y + h * 0.36, z - 0.262, { r: 0 });
}

/** Growing tray as it comes off the towers; the heads on it are instanced with the rest. */
function tray(k: Kit, c: Pal, x: number, y: number, z: number) {
  k.box("plastic", c.label, 0.96, 0.07, 0.62, x, y, z, { r: 0.02 });
  k.box("plastic", c.trim, 0.88, 0.006, 0.54, x, y + 0.067, z, { r: 0 });
}
const TRAYS: [number, number, number][] = [[7.6, 0.87, -9.7], [9.4, 0.87, -9.7], [11.4, 0.87, -9.7], [6.67, 1.87, -7.55]];

function bench(k: Kit, c: Pal, w: number, d: number, y = 0.9) {
  k.box("metal", c.steel, w, 0.05, d, 0, y - 0.05, 0, { r: 0.012 });
  k.box("metal", c.steelDark, w - 0.12, 0.03, d - 0.1, 0, 0.26, 0, { r: 0 });
  for (const x of [-w / 2 + 0.07, w / 2 - 0.07]) for (const z of [-d / 2 + 0.07, d / 2 - 0.07]) k.box("metal", c.steel, 0.045, y - 0.05, 0.045, x, 0.03, z, { r: 0.01 });
}

function harvestCell(k: Kit, c: Pal) {
  const S = 1.9;
  // Base plate and guarding: aluminium posts, clear polycarbonate, a solid kick rail. Gaps where product passes.
  k.box("paint", c.trim, 3.86, 0.03, 3.86, 0, 0.04, 0, { r: 0.01 });
  const post = (x: number, z: number) => {
    k.box("paint", c.trim, 0.07, 2.05, 0.07, x, 0.05, z, { r: 0.018 });
    k.box("plastic", c.charcoal, 0.076, 0.04, 0.076, x, 2.1, z, { r: 0.012 });
  };
  const panel = (x0: number, z0: number, x1: number, z1: number, y0 = 0.24) => {
    const w = Math.hypot(x1 - x0, z1 - z0) - 0.08, ry = Math.atan2(-(z1 - z0), x1 - x0), x = (x0 + x1) / 2, z = (z0 + z1) / 2;
    k.box("glass", c.glass, w, 2.02 - y0, 0.012, x, y0, z, { r: 0, ry, a: 0.12 });
    for (const y of [y0 - 0.03, 2.03]) k.box("metal", c.steel, w, 0.04, 0.04, x, y, z, { r: 0.008, ry });
    if (y0 < 0.5) k.box("paint", c.trim, w, 0.12, 0.03, x, 0.07, z, { r: 0.008, ry });
  };
  const run = (pts: [number, number][], skip: number[] = []) =>
    pts.forEach((p, i) => {
      post(...p);
      const q = pts[i + 1];
      if (q) panel(p[0], p[1], q[0], q[1], skip.includes(i) ? 1.4 : 0.24);
    });
  run([[-S, -S], [0, -S], [0.72, -S]]);
  run([[1.82, -S], [S, -S + 0.12], [S, 0], [S, S], [0, S], [-0.66, S]]);
  run([[-1.62, S], [-S, S - 0.12], [-S, 0], [-S, -S + 0.12]]);
  k.box("metal", c.steel, 1.0, 0.04, 0.04, 1.27, 2.03, -S);
  k.box("metal", c.steel, 0.96, 0.04, 0.04, -1.14, 2.03, S);
  // Light-curtain posts either side of the out-feed.
  for (const x of [0.8, 1.74]) {
    k.box("paint", c.charcoal, 0.07, 1.3, 0.09, x, 0.62, -S - 0.1, { r: 0.02 });
    k.box("glow", c.dim, 0.02, 1.1, 0.004, x, 0.72, -S - 0.148, { r: 0 });
  }

  // Indexing gutter in from the back, belt out to the main line, both at working height.
  k.at(PICK[0], 0, 4.1, Math.PI / 2, () => conveyor(k, c, 4.7, { w: 0.56, y: 0.78, guides: false, motor: false }));
  for (const e of [-0.16, 0.16]) k.box("plastic", c.label, 0.06, 0.1, 4.6, PICK[0] + e, 0.77, 1.75, { r: 0.015 });
  k.at(PLACE[0], 0, 0.1, Math.PI / 2, () => conveyor(k, c, 6.2, { w: 0.62, y: 0.96 }));
  // Merge chute over the main belt.
  k.at(PLACE[0], 0, -6.55, 0, () => {
    k.extrude("metal", c.steel, archOutline(0.74, 0.56, 0.08, 0.03), 0.74, 0, 1.14, 0);
    k.box("metal", c.steel, 0.74, 0.4, 0.03, 0, 1.02, -0.38, { r: 0.01 });
  });
  // Arm pedestal, drive cabinet with cooling slots, and the cable run between them.
  k.at(ARM[0], 0, ARM[1], 0, () => {
    k.box("metal", c.steelDark, 0.86, 0.04, 0.86, 0, 0.07, 0, { r: 0.01 });
    k.turn("paint", c.charcoal, [[0.36, 0.1], [0.36, 0.16], [0.27, 0.24], [0.25, 0.46], [0.3, 0.52], [0.3, 0.56], [0, 0.56]], 0, 0, 0, "y", 22);
    for (let i = 0; i < 8; i++) k.cyl("metal", c.steel, 0.025, 0.03, Math.cos((i * Math.PI) / 4 + 0.4) * 0.32, 0.17, Math.sin((i * Math.PI) / 4 + 0.4) * 0.32, "y", 6);
  });
  k.at(0.55, 0, 1.45, Math.PI, () => {
    k.box("paint", c.body, 0.9, 1.0, 0.5, 0, 0.1, 0, { r: 0.04 });
    k.box("paint", c.panel, 0.82, 0.86, 0.02, 0, 0.17, 0.255, { r: 0.008 });
    for (let i = 0; i < 5; i++) k.box("plastic", c.black, 0.5, 0.016, 0.01, 0, 0.28 + i * 0.045, 0.27, { r: 0 });
    k.at(-0.1, 1.26, 0.1, 0, () => screen(k, c, 0.4, 0.3, 8));
    k.box("metal", c.steel, 0.05, 0.12, 0.05, -0.1, 1.05, 0.07);
  });
  k.hose("plastic", c.black, [[0.45, 0.3, 1.2], [0.42, 0.1, 1.0], [0.25, 0.1, 0.85], [0.18, 0.3, 0.7]], 0.04);
  beaconPole(k, c, S - 0.02, 2.05, 2.46, S);
}

function quality(k: Kit, c: Pal) {
  for (const x of [20, 22, 37, 39]) hatch(k, c, x);

  // QA-01, checkweigher: its own short weigh belt between two gaps, a camera hood before it, a screen on a column.
  for (const [a, b] of [[21.96, 24.3], [26.5, 29.2]] as const) k.at(a, 0, LINE_Z, 0, () => conveyor(k, c, b - a));
  k.at(24.36, 0, LINE_Z, 0, () => conveyor(k, c, 2.08, { w: 1.0, hung: true, guides: false, motor: false }));
  k.at(25.5, 0, LINE_Z, 0, () => {
    k.box("paint", c.body, 1.9, 0.44, 0.9, 0, 0.18, 0, { r: 0.05 });
    for (const x of [-0.7, 0.7]) {
      k.cyl("metal", c.steel, 0.09, 0.1, x, 0.67, 0, "y", 14); // load cells
      for (const z of [-0.36, 0.36]) k.cyl("metal", c.steelDark, 0.04, 0.16, x, 0.1, z, "y", 8);
    }
    for (const z of [-0.3, 0.3]) k.box("glow", c.dim, 1.5, 0.018, 0.012, 0, 0.45, Math.sign(z) * 0.452, { r: 0 });
    k.at(0.45, 0, 0.72, 0, () => {
      k.box("metal", c.steel, 0.08, 1.5, 0.08, 0, 0.05, 0);
      k.at(0, 1.74, -0.06, Math.PI, () => screen(k, c, 0.92, 0.56, 1));
    });
    k.extrude("paint", c.body, archOutline(1.5, 1.0, 0.2, 0.09), 0.6, -0.72, 1.32, 0, { ry: Math.PI / 2 });
    k.cyl("paint", c.charcoal, 0.07, 0.24, -0.72, 1.9, 0, "y", 12);
    k.box("glow", c.lamp, 0.4, 0.015, 1.1, -0.72, 1.715, 0, { r: 0 });
    beaconPole(k, c, 1.1, 0.1, 1.5, 0.66);
  });

  // QA-02, optical grader: scan bay behind glass, cameras and light bars in the roof.
  k.at(29.26, 0, LINE_Z, 0, () => conveyor(k, c, 3.5, { hung: true, motor: false, guides: false }));
  k.at(31, 0, LINE_Z, 0, () => {
    enclosure(k, c, 3.5, 2.1, 2.3, { roof: 0.42 });
    for (const z of [-0.62, 0.62]) k.box("glow", c.lamp, 2.7, 0.02, 0.05, 0, 1.85, z, { r: 0 });
    for (const x of [-0.8, 0, 0.8]) {
      k.cyl("paint", c.charcoal, 0.08, 0.2, x, 1.8, 0.1, "y", 12);
      k.cyl("glow", c.screen, 0.05, 0.02, x, 1.69, 0.1, "y", 10);
    }
    k.box("metal", c.steelDark, 2.9, 0.05, 0.05, 0, 1.72, 0.3);
    k.box("paint", c.trim, 1.0, 0.2, 0.7, -0.7, 2.29, 0.25, { r: 0.04 });
    for (let i = 0; i < 5; i++) k.box("plastic", c.charcoal, 0.8, 0.018, 0.01, -0.7, 2.33 + i * 0.03, -0.105, { r: 0 });
    beaconPole(k, c, 1.4, 2.28, 2.5, 0.6);
    k.at(1.0, 2.12, -1.06, Math.PI, () => screen(k, c, 0.8, 0.3, 5));
  });

  // Reject lane: a pusher over the belt, a short chute and a grey tote for hand trimming.
  k.at(32.82, 0, LINE_Z, 0, () => conveyor(k, c, 4.6));
  k.at(37.46, 0, LINE_Z, 0, () => conveyor(k, c, 3.3));
  k.at(REJECT_X, 0, LINE_Z, 0, () => {
    for (const z of [-0.7, 0.7]) k.box("metal", c.steel, 0.06, 1.3, 0.06, 0.45, 0.05, z);
    k.box("paint", c.trim, 0.14, 0.12, 1.5, 0.45, 1.34, 0, { r: 0.03 });
    k.box("plastic", c.charcoal, 0.5, 0.22, 0.03, 0.2, 0.9, 0.42, { r: 0.01 });
    k.cyl("metal", c.steel, 0.025, 0.3, 0.2, 1.01, 0.56, "z", 8);
    k.cyl("paint", c.charcoal, 0.06, 0.3, 0.2, 1.01, 0.8, "z", 12);
    k.extrude("metal", c.steel, [[0.55, 0.8], [1.35, 0.57], [1.35, 0.6], [0.55, 0.83]], 0.62, 0, 0, 0, { ry: Math.PI / 2 });
    for (const x of [-0.31, 0.31]) k.box("metal", c.steel, 0.02, 0.1, 0.84, x, 0.7, -0.95, { r: 0, rx: 0.28 });
    crate(k, c, 0, 0.1, -1.66, 0.42);
  });
  lab(k, c);
}

/** QA-03: a glass room with a wet bench, microscope, fume hood, incubator and fridge. */
function lab(k: Kit, c: Pal) {
  k.at(31.5, 0, -26.5, 0, () => {
    const W = 6, D = 4, H = 2.6;
    k.box("paint", c.panel, W, 0.06, D, 0, 0.03, 0, { r: 0.015 });
    // Slim aluminium frame, glass between, no roof so the benches read from above.
    const post = (x: number, z: number) => k.box("metal", c.steel, 0.07, H, 0.07, x, 0.05, z, { r: 0.015 });
    for (const x of [-3, -1, 1, 3]) for (const z of [-2, 2]) post(x, z);
    for (const x of [-3, 3]) post(x, 0);
    for (const z of [-2, 2]) for (const y of [0.05, H - 0.02]) k.box("metal", c.steel, W, 0.06, 0.07, 0, y, z, { r: 0.012 });
    for (const x of [-3, 3]) for (const y of [0.05, H - 0.02]) k.box("metal", c.steel, 0.07, 0.06, D, x, y, 0, { r: 0.012 });
    for (const x of [-2, 0, 2]) for (const z of [-2, 2]) k.box("glass", c.glass, 1.93, H - 0.13, 0.012, x, 0.11, z, { r: 0, a: z < 0 ? 0.07 : 0.1 });
    for (const x of [-3, 3]) for (const z of [-1, 1]) k.box("glass", c.glass, 0.012, H - 0.13, 1.93, x, 0.11, z, { r: 0, a: 0.08 });
    for (const z of [-2.012]) k.box("glass", c.label, 5.8, 0.09, 0.004, 0, 1.3, z, { r: 0, a: 0.35 }); // manifestation strip
    // Door in the east bay.
    k.box("metal", c.steel, 0.05, 2.1, 0.05, 3, 0.1, 0.55);
    k.box("metal", c.steel, 0.05, 0.05, 1.3, 3, 2.15, 1.2);
    k.cyl("metal", c.steel, 0.016, 0.6, 3.07, 1.1, 0.72, "y", 6);

    // Two light bars slung between the frames.
    for (const z of [-0.75, 1.0]) {
      k.box("paint", c.trim, 5.9, 0.05, 0.12, 0, H - 0.02, z, { r: 0.015 });
      k.box("glow", c.lamp, 5.2, 0.012, 0.07, 0, H - 0.035, z, { r: 0 });
    }
    // Back bench: carcass, pale worktop, drawers, sink, instruments.
    const bz = 1.55;
    k.box("paint", c.body, 3.5, 0.78, 0.72, -1.1, 0.14, bz, { r: 0.015 });
    k.box("paint", c.label, 3.6, 0.05, 0.8, -1.1, 0.92, bz, { r: 0.012 });
    for (let i = 0; i < 5; i++) {
      k.box("paint", c.panel, 0.66, 0.46, 0.02, -2.5 + i * 0.7, 0.18, bz - 0.365, { r: 0.006 });
      k.box("paint", c.panel, 0.66, 0.2, 0.02, -2.5 + i * 0.7, 0.67, bz - 0.365, { r: 0.006 });
      k.box("metal", c.steelDark, 0.2, 0.016, 0.02, -2.5 + i * 0.7, 0.8, bz - 0.385, { r: 0 });
    }
    k.box("metal", c.steelDark, 0.5, 0.012, 0.42, -0.1, 0.965, bz, { r: 0 });
    k.hose("metal", c.steel, [[-0.1, 0.96, bz + 0.28], [-0.1, 1.28, bz + 0.26], [-0.1, 1.32, bz + 0.1], [-0.1, 1.2, bz + 0.02]], 0.016, 6, 4);
    k.box("paint", c.body, 0.5, 0.36, 0.42, -2.5, 0.97, bz, { r: 0.04 }); // plate reader
    k.at(-2.5, 1.17, bz - 0.22, Math.PI, () => screen(k, c, 0.3, 0.18, 2));
    for (let i = 0; i < 6; i++) k.cyl("plastic", i % 2 ? c.bag : c.trim, 0.035, 0.14, 0.32 + (i % 3) * 0.1, 1.04, bz - 0.1 + Math.floor(i / 3) * 0.12, "y", 8, 0.026);
    // Island with microscope, screen and plates; stools.
    k.at(-1.2, 0, -0.75, 0, () => {
      bench(k, c, 2.6, 0.8, 0.92);
      k.at(-0.7, 0.92, 0, 0, () => {
        k.box("paint", c.charcoal, 0.26, 0.04, 0.34, 0, 0, 0, { r: 0.015 });
        k.box("paint", c.label, 0.09, 0.4, 0.1, 0, 0.03, 0.12, { r: 0.03 });
        k.box("paint", c.label, 0.1, 0.1, 0.34, 0, 0.36, 0, { r: 0.03 });
        k.cyl("paint", c.charcoal, 0.035, 0.16, 0, 0.29, -0.1, "y", 10, 0.045);
        k.box("metal", c.steelDark, 0.2, 0.02, 0.18, 0, 0.17, -0.06, { r: 0 });
        for (const x of [-0.035, 0.035]) k.cyl("plastic", c.black, 0.022, 0.16, x, 0.5, 0.1, "y", 8, 0.026);
      });
      k.at(0.25, 1.22, 0.12, Math.PI, () => screen(k, c, 0.62, 0.38, 7));
      k.box("metal", c.steel, 0.05, 0.14, 0.05, 0.25, 0.92, 0.14);
      for (let i = 0; i < 8; i++) k.cyl("plastic", i % 3 ? c.label : "#d9c98c", 0.055, 0.02, 0.72 + (i % 4) * 0.13, 0.935 + (i > 3 ? 0.022 : 0), -0.12 + (i % 2) * 0.13, "y", 10);
      for (const x of [-0.7, 0.3]) {
        k.cyl("plastic", c.charcoal, 0.18, 0.06, x, 0.62, -0.72, "y", 14);
        k.cyl("metal", c.steel, 0.025, 0.5, x, 0.35, -0.72, "y", 6);
        k.cyl("metal", c.steelDark, 0.2, 0.03, x, 0.09, -0.72, "y", 14, 0.12);
      }
    });
    // Fume hood, then the sample fridge with a glass door.
    k.at(1.35, 0, 1.45, 0, () => {
      k.box("paint", c.body, 1.2, 0.84, 0.86, 0, 0.1, 0, { r: 0.02 });
      k.box("paint", c.label, 1.24, 0.05, 0.9, 0, 0.92, 0);
      for (const x of [-0.56, 0.56]) k.box("paint", c.body, 0.1, 1.2, 0.86, x, 0.96, 0, { r: 0.02 });
      k.box("paint", c.body, 1.22, 0.4, 0.88, 0, 1.95, 0, { r: 0.04 });
      k.box("paint", c.panel, 1.04, 1.0, 0.04, 0, 0.96, 0.38, { r: 0 });
      k.box("glow", c.lamp, 0.9, 0.015, 0.06, 0, 1.94, -0.1, { r: 0 });
      k.box("glass", c.glass, 1.02, 0.55, 0.012, 0, 1.4, -0.4, { r: 0, a: 0.2 });
      k.box("metal", c.steel, 1.02, 0.03, 0.03, 0, 1.38, -0.41, { r: 0.008 });
      k.cyl("metal", c.steel, 0.14, 0.26, 0, 2.44, 0.1, "y", 14);
      for (const x of [-0.25, 0.05, 0.26]) k.cyl("glass", "#cfe4ee", 0.07, 0.2, x, 1.07, 0.05, "y", 10, 0.03);
    });
    k.at(2.5, 0, 1.5, 0, () => {
      k.box("paint", c.body, 0.78, 1.95, 0.72, 0, 0.08, 0, { r: 0.04 });
      k.box("paint", c.charcoal, 0.62, 1.5, 0.02, 0, 0.36, -0.355, { r: 0.01 });
      k.box("glow", "#c7dde4", 0.54, 1.38, 0.004, 0, 0.42, -0.367, { r: 0 });
      for (let i = 0; i < 4; i++) {
        k.box("plastic", c.steelDark, 0.54, 0.02, 0.012, 0, 0.62 + i * 0.32, -0.372, { r: 0 });
        for (let j = 0; j < 4; j++) k.box("plastic", (i + j) % 3 ? c.trim : c.charcoal, 0.08, 0.1 + ((i * j) % 3) * 0.03, 0.012, -0.18 + j * 0.12, 0.64 + i * 0.32, -0.374, { r: 0 });
      }
      k.cyl("metal", c.steel, 0.016, 0.7, -0.34, 1.1, -0.42, "y", 6);
    });
    k.box("metal", c.steelDark, 0.3, 0.04, 0.3, 2.6, H - 0.03, 1.6);
    beaconPole(k, c, 2.6, H, 2.86, 1.6);
  });
}

function wash(k: Kit, c: Pal) {
  k.at(40.8, 0, LINE_Z, 0, () => conveyor(k, c, 4.4, { hung: true, motor: false, guides: false }));
  k.at(43, 0, LINE_Z, 0, () => {
    // Deep stainless flume on legs with a rolled lip; heads float down it under spray.
    const L = 4.3, D = 2.3;
    for (const x of [-1.9, 0, 1.9]) for (const z of [-0.95, 0.95]) {
      k.box("metal", c.steel, 0.07, 0.4, 0.07, x, 0.07, z);
      k.cyl("plastic", c.black, 0.06, 0.03, x, 0.06, z, "y", 8, 0.03);
    }
    k.extrude("metal", c.steel, [[-0.9, 0.36], [0.9, 0.36], [1.12, 0.62], [1.12, 1.06], [1.06, 1.06], [1.06, 0.84], [-1.06, 0.84], [-1.06, 1.06], [-1.12, 1.06], [-1.12, 0.62]], L, 0, 0, 0, { ry: Math.PI / 2 });
    for (const x of [-1, 1]) k.box("metal", c.steel, 0.03, 0.16, 2.1, x * (L / 2 - 0.015), 0.84, 0, { r: 0 });
    for (const z of [-1.1, 1.1]) k.cyl("metal", c.steel, 0.04, L + 0.04, 0, 1.06, z, "x", 8);
    for (const x of [-1.35, 0, 1.35]) k.box("metal", c.steelDark, 0.03, 0.4, 0.02, x, 0.62, -D / 2 + 0.02, { r: 0 });
    // Spray manifold: two headers, five cross bars with nozzles.
    for (const z of [-0.8, 0.8]) {
      k.cyl("metal", c.steel, 0.035, 3.0, -0.45, 1.86, z, "x", 8);
      for (const x of [-1.9, 1.0]) k.box("metal", c.steel, 0.045, 0.82, 0.045, x, 1.06, z);
    }
    for (let i = 0; i < 5; i++) {
      const x = -1.8 + i * 0.68;
      k.cyl("metal", c.steel, 0.024, 1.6, x, 1.86, 0, "z", 7);
      for (let j = 0; j < 5; j++) k.cyl("plastic", c.charcoal, 0.018, 0.07, x, 1.8, -0.6 + j * 0.3, "y", 5, 0.03);
    }
    // Curved clear cover over the spray bay.
    k.extrude("glass", c.glass, archOutline(2.0, 1.0, 0.35, 0.012), 3.1, -0.45, 1.55, 0, { ry: Math.PI / 2, a: 0.1 });
    for (const x of [-2.0, 1.1]) k.extrude("metal", c.steel, archOutline(2.02, 1.02, 0.36, 0.05), 0.05, x, 1.56, 0, { ry: Math.PI / 2 });
    // Spin dryer hood and air knives at the exit.
    k.extrude("paint", c.body, archOutline(2.1, 1.0, 0.26, 0.12), 0.9, 1.68, 1.52, 0, { ry: Math.PI / 2 });
    k.box("paint", c.panel, 0.62, 0.3, 0.02, 1.68, 1.4, -1.06, { r: 0.01 });
    k.cyl("paint", c.charcoal, 0.2, 0.34, 1.68, 2.18, 0.2, "y", 16);
    k.cyl("metal", c.steel, 0.07, 1.6, 2.2, 1.34, 0, "z", 12);
    k.hose("plastic", c.charcoal, [[1.68, 2.3, 0.2], [1.95, 2.35, 0.7], [2.2, 1.8, 0.95], [2.2, 1.36, 0.78]], 0.06, 7);
    // Pump, filter housing and pipework on the visible side.
    k.box("paint", c.trim, 0.5, 0.06, 0.4, -1.2, 0.05, -1.3);
    k.cyl("paint", c.charcoal, 0.13, 0.36, -1.12, 0.27, -1.3, "x", 14);
    k.turn("metal", c.steel, [[0.09, -0.1], [0.17, -0.06], [0.17, 0.06], [0.09, 0.1]], -1.4, 0.27, -1.3, "x", 14);
    k.hose("metal", c.steel, [[-1.42, 0.4, -1.3], [-1.42, 0.7, -1.3], [-1.55, 1.2, -1.24], [-1.9, 1.7, -1.02], [-1.9, 1.86, -0.8]], 0.035, 7);
    k.cyl("metal", c.steel, 0.14, 0.7, -0.5, 0.5, -1.32, "y", 14);
    k.hose("metal", c.steel, [[-0.94, 0.27, -1.3], [-0.7, 0.27, -1.34], [-0.62, 0.24, -1.32]], 0.03, 6);
    k.at(0.55, 0.86, -1.2, Math.PI, () => screen(k, c, 0.5, 0.34, 4));
    beaconPole(k, c, 1.68, 2.0, 2.4, -0.55);
  });
}

function pack(k: Kit, c: Pal) {
  k.at(45.26, 0, LINE_Z, 0, () => conveyor(k, c, 3.44, { drip: true }));
  // Punnet de-nester and filler: a tall magazine of nested punnets over the belt.
  k.at(FILL_X, 0, LINE_Z, 0, () => {
    for (const x of [-0.55, 0.55]) for (const z of [-0.74, 0.74]) k.box("metal", c.steel, 0.07, 1.3, 0.07, x, 0.05, z);
    k.box("paint", c.body, 1.26, 0.6, 1.7, 0, 1.2, 0, { r: 0.09 });
    k.box("paint", c.panel, 1.0, 0.36, 0.02, 0, 1.32, -0.855, { r: 0.01 });
    for (const z of [-0.34, 0.34]) {
      for (let i = 0; i < 9; i++) k.box("plastic", i % 2 ? c.label : c.trim, 0.46, 0.045, 0.36, -0.1, 1.82 + i * 0.05, z, { r: 0.012 });
      for (const x of [-0.36, 0.16]) k.box("metal", c.steel, 0.025, 0.62, 0.025, x, 1.8, z - 0.2, { r: 0 });
    }
    k.at(0.42, 1.98, -0.6, Math.PI - 0.3, () => screen(k, c, 0.4, 0.3, 3));
    k.box("metal", c.steel, 0.04, 0.12, 0.04, 0.42, 1.78, -0.58);
  });

  // SEAL-01: film lidder. The heads are the punnets' lids going on; film feeds from the roll above.
  k.at(48.74, 0, LINE_Z, 0, () => conveyor(k, c, 3.52, { hung: true, motor: false, guides: false }));
  k.at(SEAL_X, 0, LINE_Z, 0, () => {
    enclosure(k, c, 3.2, 2.2, 2.5, { roof: 0.34 });
    for (const x of [-0.6, 0.6]) for (const z of [-0.42, 0.42]) k.cyl("metal", c.steel, 0.035, 1.24, x, 1.55, z, "y", 8);
    k.box("metal", c.steelDark, 1.6, 0.06, 1.3, 0, 2.08, 0);
    for (const z of [-0.5, 0.5]) k.box("paint", c.trim, 0.08, 0.42, 0.08, -0.95, 2.48, z);
    k.cyl("plastic", c.label, 0.24, 0.86, -0.95, 2.84, 0, "z", 22);
    k.cyl("plastic", c.card, 0.07, 0.98, -0.95, 2.84, 0, "z", 12);
    k.box("paint", c.body, 0.9, 0.22, 0.9, 0.35, 2.48, 0.3, { r: 0.05 });
    beaconPole(k, c, 1.3, 2.48, 2.72, -0.6);
    k.at(1.72, 1.55, -0.7, Math.PI * 0.72, () => screen(k, c, 0.42, 0.32, 9));
    k.box("metal", c.steel, 0.24, 0.04, 0.04, 1.62, 1.53, -0.66);
  });

  // Case packer, then rollers out to the label applicator at the end of the line.
  k.at(52.34, 0, LINE_Z, 0, () => conveyor(k, c, 2.7));
  k.at(CASE_X, 0, LINE_Z, 0, () => {
    for (const x of [-0.6, 0.6]) for (const z of [-0.85, 0.85]) k.box("paint", c.trim, 0.09, 1.9, 0.09, x, 0.05, z, { r: 0.02 });
    k.box("paint", c.body, 1.34, 0.3, 1.84, 0, 1.9, 0, { r: 0.06 });
    k.box("paint", c.body, 1.2, 0.5, 1.6, 0, 1.24, 0.04, { r: 0.05 });
    k.box("metal", c.steel, 0.07, 0.07, 1.6, 0, 2.2, 0);
    k.cyl("paint", c.charcoal, 0.09, 0.34, 0.3, 2.37, 0.3, "y", 12);
    // Blanks leaning in the magazine on the visible side.
    k.box("metal", c.steel, 1.0, 0.05, 0.9, 0, 0.6, -1.3);
    for (const x of [-0.46, 0.46]) k.box("metal", c.steel, 0.05, 0.6, 0.05, x, 0.05, -1.65);
    for (let i = 0; i < 9; i++) k.box("cardboard", i % 2 ? c.card : c.cardEdge, 0.86, 0.72, 0.025, 0, 0.66, -1.62 + i * 0.05, { r: 0, rx: -0.18 });
  });
  k.at(55.1, 0, LINE_Z, 0, () => conveyor(k, c, 2.3, { rollers: true }));
  k.at(57, 0, LINE_Z, 0, () => {
    k.extrude("paint", c.body, archOutline(1.6, 1.5, 0.2, 0.1), 0.9, 0, 0.85, 0, { ry: Math.PI / 2 });
    k.box("paint", c.panel, 0.05, 1.36, 1.4, 0.4, 0.15, 0);
    k.cyl("plastic", c.label, 0.17, 0.12, -0.1, 1.8, -0.4, "z", 18);
    k.cyl("plastic", c.charcoal, 0.05, 0.16, -0.1, 1.8, -0.4, "z", 10);
  });

  // Finished pallets waiting for the robots, and packaging stock along the north wall.
  for (let i = 0; i < 3; i++) k.at(53.5 + (i % 2) * 2, 0, -11 - Math.floor(i / 2) * 2.2, 0, () => pallet(k, c, 3 + (i % 2), i));
  k.at(41.6, 0, -27.4, 0, () => {
    pallet(k, c, 0, 0);
    for (let i = 0; i < 9; i++) for (const x of [-0.36, 0.36]) k.box("cardboard", i % 2 ? c.card : c.cardEdge, 0.68, 0.1, 1.24 - (i % 3) * 0.03, x, 0.16 + i * 0.1, 0, { r: 0.004 });
  });
  k.at(44, 0, -27.4, 0, () => {
    pallet(k, c, 0, 0);
    for (const x of [-0.36, 0.36]) for (const z of [-0.36, 0.36]) for (let j = 0; j < 2; j++) {
      k.cyl("plastic", c.label, 0.3, 0.46, x, 0.4 + j * 0.5, z, "y", 18);
      k.cyl("cardboard", c.card, 0.08, 0.48, x, 0.4 + j * 0.5, z, "y", 10);
    }
  });
  k.at(46.4, 0, -27.4, 0, () => {
    pallet(k, c, 0, 0);
    for (let x = 0; x < 3; x++) for (let z = 0; z < 3; z++) for (let i = 0; i < 7; i++) k.box("plastic", i % 2 ? c.label : c.trim, 0.42, 0.1, 0.42, -0.45 + x * 0.45, 0.16 + i * 0.11, -0.45 + z * 0.45, { r: 0.015 });
  });

  // Stretch wrapper: turntable base, mast and controls (the load and film carriage move, see Wrapper).
  k.at(WRAP[0], 0, WRAP[1], 0, () => {
    k.turn("metal", c.steelDark, [[1.02, 0.03], [1.02, 0.09], [0.98, 0.11], [0, 0.11]], 0, 0, 0, "y", 32);
    k.box("paint", c.body, 0.5, 2.35, 0.36, 1.42, 0.05, 0, { r: 0.05 });
    k.box("plastic", c.black, 0.02, 2.0, 0.14, 1.16, 0.25, 0, { r: 0 });
    k.box("paint", c.charcoal, 0.5, 0.12, 0.7, 1.3, 0.04, 0);
    k.at(1.42, 1.5, -0.21, Math.PI, () => screen(k, c, 0.32, 0.26, 6));
  });
}
const WRAP: [number, number] = [55.7, -15.2];

/** Timber pallet, with `layers` of taped, labelled cartons. */
function pallet(k: Kit, c: Pal, layers: number, seed: number) {
  for (const z of [-0.68, 0, 0.68]) {
    k.box("cardboard", c.wood, 1.5, 0.02, 0.12, 0, 0.03, z, { r: 0 });
    for (const x of [-0.68, 0, 0.68]) k.box("cardboard", c.wood, 0.14, 0.08, 0.12, x, 0.05, z, { r: 0 });
  }
  for (let i = 0; i < 7; i++) k.box("cardboard", i % 2 ? c.wood : c.cardEdge, 0.17, 0.022, 1.5, -0.66 + i * 0.22, 0.13, 0, { r: 0 });
  const h = 0.32;
  for (let y = 0; y < layers; y++)
    for (let a = 0; a < 3; a++)
      for (let b = 0; b < 2; b++) {
        // Layers alternate direction, the way a stable load is stacked.
        const flip = (y + seed) % 2 === 0;
        const u = -0.48 + a * 0.48, v1 = -0.36 + b * 0.72;
        const [x, z, w, d] = flip ? [u, v1, 0.472, 0.712] : [v1, u, 0.712, 0.472];
        const y0 = 0.155 + y * h;
        k.box("cardboard", (a * 7 + b * 3 + y * 5 + seed) % 4 ? c.card : c.cardEdge, w, h - 0.006, d, x, y0, z, { r: 0.012 });
        if (y === layers - 1) k.box("cardboard", c.label, flip ? 0.06 : w, 0.004, flip ? d : 0.06, x, y0 + h - 0.007, z, { r: 0 });
        if (b === 0 && flip) k.box("cardboard", c.label, 0.2, 0.13, 0.004, x, y0 + 0.1, z - d / 2 - 0.001, { r: 0 });
        else if (a === 0 && !flip) k.box("cardboard", c.label, 0.2, 0.13, 0.004, x, y0 + 0.1, z - d / 2 - 0.001, { r: 0 });
      }
  if (layers) k.box("glass", "#e6eef3", 1.47, layers * h, 1.47, 0, 0.155, 0, { r: 0.02, a: 0.14 });
}

const build = (k: Kit, c: Pal) => {
  harvest(k, c);
  quality(k, c);
  wash(k, c);
  pack(k, c);
};

/* Product --------------------------------------------------------------- */

/** One head of butterhead lettuce: three rings of cupped leaves round a pale heart. */
function lettuce() {
  const k = new Kit(false);
  k.turn("plastic", "#7fae4c", [[0.03, -0.1], [0.12, -0.05], [0.13, 0.02], [0, 0.1]], 0, 0, 0, "y", 8);
  const leaf = (a: number, r: number, y: number, w: number, tilt: number, color: string) => {
    // A shallow fan of four panels, its rim lifted and waved.
    const p: [number, number][] = [[0, -0.02], [w * 0.7, 0], [w, 0.03]];
    k.turn("plastic", color, p, Math.cos(a) * r, y, Math.sin(a) * r, "y", 5, { ry: -a, rz: tilt });
  };
  for (let i = 0; i < 7; i++) leaf((i / 7) * Math.PI * 2, 0.115, -0.045 + (i % 2) * 0.012, 0.085, 0.35, i % 2 ? "#66a240" : "#74b14b");
  for (let i = 0; i < 6; i++) leaf(((i + 0.5) / 6) * Math.PI * 2, 0.085, 0.015 + (i % 2) * 0.01, 0.075, 0.6, i % 2 ? "#86c158" : "#7db751");
  for (let i = 0; i < 4; i++) leaf(((i + 0.2) / 4) * Math.PI * 2, 0.04, 0.062, 0.055, 0.7, "#a4d274");
  return k.solid();
}

/** Clear punnet base with a rim, its lid, and the retail case. */
function packs(c: Pal) {
  const base = new Kit(false), lid = new Kit(false), box = new Kit(false);
  base.box("plastic", c.label, 0.42, 0.06, 0.36, 0, 0, 0, { r: 0.02 });
  for (const s of [-1, 1]) {
    base.box("plastic", c.label, 0.46, 0.02, 0.03, 0, 0.13, s * 0.185, { r: 0 });
    base.box("plastic", c.label, 0.03, 0.02, 0.38, s * 0.215, 0.13, 0, { r: 0 });
    for (const e of [-1, 1]) base.box("plastic", c.label, 0.02, 0.09, 0.02, s * 0.205, 0.05, e * 0.175, { r: 0 });
  }
  lid.box("plastic", "#ffffff", 0.45, 0.13, 0.38, 0, 0.13, 0, { r: 0.03 });
  box.box("cardboard", c.card, 0.6, 0.34, 0.46, 0, 0, 0, { r: 0.012 });
  box.box("cardboard", c.label, 0.602, 0.004, 0.06, 0, 0.338, 0, { r: 0 });
  box.box("cardboard", c.label, 0.24, 0.16, 0.004, 0.08, 0.1, -0.231, { r: 0 });
  box.box("cardboard", c.charcoal, 0.16, 0.05, 0.004, 0.08, 0.12, -0.233, { r: 0 });
  return { base: base.solid(), lid: lid.solid(), box: box.solid() };
}

/** Joint-space poses, cylindrical about the arm: yaw, reach, wrist height. */
const yawOf = ([x, z]: [number, number]) => Math.atan2(-(z - ARM[1]), x - ARM[0]);
const reachOf = ([x, z]: [number, number]) => Math.hypot(x - ARM[0], z - ARM[1]);
const TOOL = 0.5;
const L1 = 0.98, L2 = 0.92;
/** Shoulder axis: height above the floor and set-forward from the yaw axis. */
const SH = 1.0, SF = 0.12;
const HI = 1.02 + TOOL + 0.5, LO_PICK = 0.92 + TOOL, LO_PLACE = 1.06 + TOOL;
const YP = yawOf(PICK), YQ = yawOf(PLACE), RP = reachOf(PICK), RQ = reachOf(PLACE);
/** The way round between pick and place goes over the front of the cell, clear of the drive cabinet. */
const KEYS: [t: number, yaw: number, reach: number, y: number][] = [
  [0, YP, RP, HI],
  [0.12, YP, RP, LO_PICK],
  [0.23, YP, RP, LO_PICK],
  [0.34, YP, RP, HI],
  [0.55, YQ, RQ, HI],
  [0.64, YQ, RQ, LO_PLACE],
  [0.7, YQ, RQ, LO_PLACE],
  [0.78, YQ, RQ, HI],
  [1, YP, RP, HI],
];
/** Folded over its own base while a blade is changed. */
const PARK = { yaw: Math.PI / 2, reach: 0.85, y: 1.75 };
const CUT = 0.2, DROP = 0.67;
const pose = { yaw: 0, reach: 0, y: 0 };
function poseAt(u: number) {
  let i = 0;
  while (i < KEYS.length - 2 && u > KEYS[i + 1][0]) i++;
  const a = KEYS[i], b = KEYS[i + 1], k = smoothstep(u, a[0], b[0]);
  pose.yaw = lerp(a[1], b[1], k);
  pose.reach = lerp(a[2], b[2], k);
  pose.y = lerp(a[3], b[3], k);
}

/** The arm's moving castings, each modelled about its own joint. */
function armParts(c: Pal): BufferGeometry[] {
  const amber = c.luna;
  const turret = new Kit(false);
  turret.turn("paint", c.body, [[0.3, 0], [0.31, 0.03], [0.31, 0.12], [0.27, 0.18], [0.2, 0.2], [0, 0.2]], 0, 0, 0, "y", 24);
  turret.extrude("paint", c.body, linkOutline(0.2, 0.19, 0.42), 0.3, SF, 0.02, 0, { rz: Math.PI / 2 });
  turret.cyl("paint", c.charcoal, 0.1, 0.34, -0.16, 0.36, 0.0, "y", 14);
  turret.cyl("paint", c.charcoal, 0.19, 0.4, SF, SH - 0.56, 0, "z", 20);
  turret.hose("plastic", c.black, [[-0.26, 0.05, 0.1], [-0.34, 0.3, 0.16], [-0.14, 0.62, 0.22], [SF, 0.72, 0.24]], 0.032);
  const cap = (k: Kit, r: number, x: number, z: number) => k.turn("paint", amber, [[r, -0.02], [r, 0.012], [r * 0.82, 0.03], [r * 0.3, 0.03], [r * 0.26, 0.018], [0, 0.018]], x, 0, z, "z", 20, z > 0 ? {} : { rx: -Math.PI / 2 });

  const upper = new Kit(false);
  for (const z of [-0.255, 0.255]) {
    upper.extrude("paint", c.body, linkOutline(0.185, 0.14, L1), 0.1, 0, 0, z);
    cap(upper, 0.15, 0, z * 1.2);
    cap(upper, 0.11, L1, z * 1.2);
  }
  upper.box("paint", c.body, L1 - 0.5, 0.2, 0.46, L1 / 2, -0.1, 0, { r: 0.05 });
  upper.hose("plastic", c.black, [[-0.02, 0.2, -0.16], [0.3, 0.2, -0.2], [0.7, 0.17, -0.2], [L1, 0.22, -0.1]], 0.034, 6);
  for (const x of [0.32, 0.68]) upper.box("paint", c.charcoal, 0.05, 0.09, 0.12, x, 0.1, -0.2, { r: 0.012 });

  const fore = new Kit(false);
  fore.cyl("paint", c.charcoal, 0.135, 0.4, 0, 0, 0, "z", 18);
  fore.box("paint", c.body, 0.42, 0.28, 0.28, -0.06, -0.08, 0, { r: 0.08 });
  fore.cyl("paint", c.charcoal, 0.085, 0.16, -0.3, 0.06, 0.05, "x", 12);
  fore.turn("paint", c.body, [[0.125, 0.1], [0.125, 0.18], [0.09, 0.32], [0.075, L2 - 0.1], [0.085, L2 - 0.06], [0, L2 - 0.06]], 0, 0.04, 0, "x", 18);
  fore.turn("paint", amber, [[0.128, 0.19], [0.13, 0.2], [0.122, 0.235]], 0, 0.04, 0, "x", 18);
  for (const z of [-0.075, 0.075]) fore.extrude("paint", c.body, linkOutline(0.06, 0.075, 0.16), 0.04, L2 - 0.16, 0, z);
  fore.hose("plastic", c.black, [[-0.1, 0.24, -0.06], [0.2, 0.24, -0.08], [0.55, 0.17, -0.06], [L2 - 0.04, 0.14, -0.02], [L2 + 0.06, 0.02, 0]], 0.026, 6);

  const tool = new Kit(false);
  tool.cyl("paint", c.charcoal, 0.07, 0.24, 0, 0, 0, "z", 16);
  tool.cyl("paint", c.body, 0.062, 0.14, 0, -0.1, 0, "y", 16);
  tool.cyl("paint", amber, 0.075, 0.03, 0, -0.18, 0, "y", 18);
  tool.box("paint", c.trim, 0.2, 0.1, 0.16, 0, -0.29, 0, { r: 0.03 });
  tool.cyl("paint", c.charcoal, 0.03, 0.18, 0.13, -0.26, 0, "y", 10); // blade cylinder
  // Three curved fingers and the crescent knife below them.
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5, cx = Math.cos(a), cz = Math.sin(a);
    tool.hose("plastic", c.steelDark, [[cx * 0.07, -0.29, cz * 0.07], [cx * 0.18, -0.34, cz * 0.18], [cx * 0.22, -0.45, cz * 0.22], [cx * 0.17, -0.57, cz * 0.17]], 0.02, 6, 3);
    tool.box("plastic", c.black, 0.05, 0.09, 0.05, cx * 0.185, -0.59, cz * 0.185, { r: 0.015, ry: -a });
  }
  tool.box("plastic", c.steel, 0.05, 0.3, 0.02, 0.24, -0.6, 0, { r: 0.004 });
  tool.box("plastic", c.label, 0.2, 0.008, 0.16, 0.16, -0.61, 0, { r: 0 });
  return [turret.solid(), upper.solid(), fore.solid(), tool.solid()];
}

const LINE_N = 70;
/** Heads per cell: waiting on the gutter, riding the out-feed, and one in the gripper. */
const QUEUE = 10, OUT = 4;
const CELL_N = QUEUE + OUT + 1;
const HEADS = LINE_N + CELLS.length * CELL_N + TRAYS.length * 6;

/** All product and both arms: a few instanced draws, moved together so hand-offs line up. */
function Product() {
  const parts = useMemo(() => {
    const c = machinePalette();
    return { head: lettuce(), ...packs(c), arm: armParts(c) };
  }, []);
  useEffect(() => () => [parts.head, parts.base, parts.lid, parts.box, ...parts.arm].forEach((g) => g.dispose()), [parts]);
  const heads = useRef<InstancedMesh>(null), bases = useRef<InstancedMesh>(null), lids = useRef<InstancedMesh>(null), boxes = useRef<InstancedMesh>(null), marks = useRef<InstancedMesh>(null);
  const arms = [useRef<InstancedMesh>(null), useRef<InstancedMesh>(null), useRef<InstancedMesh>(null), useRef<InstancedMesh>(null)];
  const run0 = useTwin((s) => s.sim.assets["HRV-01"]?.status === "ACTIVE");
  const run1 = useTwin((s) => s.sim.assets["HRV-02"]?.status === "ACTIVE");
  const running = useRef([run0, run1]);
  running.current[0] = run0;
  running.current[1] = run1;
  /** Seconds of work done per cell, and how far each arm is out of its parked pose. */
  const work = useRef([1.2, 0]);
  const awake = useRef([run0 ? 1 : 0, run1 ? 1 : 0]);
  // Off-scene skeleton used to compose the joint matrices.
  const rig = useMemo(() => {
    const j = Array.from({ length: 4 }, () => new Object3D());
    j[0].add(j[1]);
    j[1].add(j[2]);
    j[2].add(j[3]);
    j[1].position.set(SF, SH - 0.56, 0);
    j[2].position.set(L1, 0, 0);
    j[3].position.set(L2, 0, 0);
    return j;
  }, []);

  useLayoutEffect(() => {
    const m = heads.current;
    if (!m) return;
    tint.set("#ffffff");
    for (let i = 0; i < HEADS; i++) m.setColorAt(i, tint);
    // Heads on the waiting trays never move.
    let i = LINE_N + CELLS.length * CELL_N;
    for (const [x, y, z] of TRAYS)
      for (let a = 0; a < 6; a++) {
        tmp.position.set(x - 0.3 + (a % 3) * 0.3, y + 0.08, z - 0.13 + Math.floor(a / 3) * 0.27);
        tmp.rotation.set(0, a * 1.3 + x, 0);
        tmp.scale.setScalar(0.78);
        tmp.updateMatrix();
        m.setMatrixAt(i++, tmp.matrix);
      }
  }, [parts]);

  useFrame(({ clock }, dt) => {
    const hm = heads.current, bm = bases.current, lm = lids.current, xm = boxes.current, mm = marks.current;
    if (!hm || !bm || !lm || !xm || !mm) return;
    const t = clock.elapsedTime, len = X1 - X0;
    const set = (m: InstancedMesh, i: number, on: boolean, y: number, s = 1) => {
      tmp.position.y = y;
      tmp.scale.setScalar(on ? s : 0);
      tmp.updateMatrix();
      m.setMatrixAt(i, tmp.matrix);
    };
    // Only what is on the belt in that form is drawn: these four are packed to the front of their lists.
    let nb = 0, nl = 0, nx = 0, nm = 0;
    for (let i = 0; i < LINE_N; i++) {
      const x = X0 + ((t * 1.2 + (i * len) / LINE_N) % len);
      const jitter = Math.sin(i * 12.9) * 0.16;
      const flagged = i % 11 === 0;
      const inQa = flagged && x > QA_IN;
      // Pushed off the belt after the grader, down the chute and into the tote.
      const out = inQa ? smoothstep(x, REJECT_X - 0.25, REJECT_X + 0.95) : 0;
      const gone = flagged && x > REJECT_X + 0.95;
      const packed = x > FILL_X, sealed = x > SEAL_X, cased = x > CASE_X;
      const px = out > 0 ? Math.min(x, REJECT_X) : x;
      const settle = smoothstep(x, FILL_X - 1.4, FILL_X - 0.2);
      tmp.position.set(px, 0, LINE_Z + jitter * (1 - settle) - out * 1.62);
      const wet = x > 41 && x < 45;
      tmp.rotation.set(0, packed ? 0 : i * 2.1, 0);
      if (packed && !cased && !gone) set(bm, nb++, true, BELT);
      if (sealed && !cased && !gone) set(lm, nl++, true, BELT);
      if (cased && !gone) set(xm, nx++, true, BELT);
      if (inQa && out < 0.05) set(mm, nm++, true, BELT + 0.012);
      tmp.rotation.set(0, i * 2.1, 0);
      const y = BELT + (packed ? 0.13 : 0.1) + (wet ? 0.05 + Math.sin(t * 3 + i * 2) * 0.02 : 0) - out * out * 0.42;
      set(hm, i, !cased && !gone, y, packed ? 0.88 : 1.12);
      hm.setColorAt(i, tint.set(inQa ? "#ffd27a" : "#ffffff"));
    }

    bm.count = nb;
    lm.count = nl;
    xm.count = nx;
    mm.count = nm;

    CELLS.forEach((cell, n) => {
      const on = running.current[n];
      const before = work.current[n];
      // A stopping arm finishes the head in hand before it parks; a starting one unfolds before it works.
      const mid = before % CYCLE > 1e-6;
      const w = (awake.current[n] += ((on || mid ? 1 : 0) - awake.current[n]) * Math.min(1, dt * 2));
      if (mid || (on && w > 0.97)) {
        const next = before + dt, whole = Math.ceil(before / CYCLE) * CYCLE;
        work.current[n] = !on && next > whole ? whole : next;
      }
      const u = (work.current[n] % CYCLE) / CYCLE;
      poseAt(u);
      const yaw = lerp(PARK.yaw, pose.yaw, w), reach = lerp(PARK.reach, pose.reach, w), h = lerp(PARK.y, pose.y, w) + (on ? 0 : Math.sin(t * 0.8) * 0.01);
      // Two-link reach, elbow up; the wrist keeps the tool plumb.
      const rx = reach - SF, ry = h - SH, d = Math.min(L1 + L2 - 0.001, Math.hypot(rx, ry));
      const a1 = Math.atan2(ry, rx) + Math.acos((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d));
      const a2 = Math.atan2(ry - L1 * Math.sin(a1), rx - L1 * Math.cos(a1));
      rig[0].position.set(cell.x + ARM[0], 0.56, cell.z + ARM[1]);
      rig[0].rotation.y = yaw;
      rig[1].rotation.z = a1;
      rig[2].rotation.z = a2 - a1;
      rig[3].rotation.z = -a2;
      rig[0].updateMatrixWorld(true);
      for (let j = 0; j < 4; j++) arms[j].current?.setMatrixAt(n, rig[j].matrixWorld);

      let i = LINE_N + n * CELL_N;
      const held = u > CUT && u < DROP;
      tmp.rotation.set(0, yaw, 0);
      tmp.position.set(cell.x + ARM[0] + Math.cos(yaw) * reach, 0, cell.z + ARM[1] - Math.sin(yaw) * reach);
      set(hm, i++, held, h - TOOL);
      const index = smoothstep(u, 0.36, 0.6);
      for (let q = 0; q < QUEUE; q++) {
        const slot = q - (u > CUT ? index : 0);
        tmp.position.set(cell.x + PICK[0], 0, cell.z + PICK[1] + slot * PITCH);
        tmp.rotation.set(0, (Math.floor(work.current[n] / CYCLE) + q) * 1.9, 0);
        set(hm, i++, !(q === 0 && u > CUT), 0.92);
      }
      for (let q = 0; q < OUT; q++) {
        const age = (u - DROP) * CYCLE + q * CYCLE, dist = age * 0.56;
        tmp.position.set(cell.x + PLACE[0], 0, cell.z + PLACE[1] - dist);
        tmp.rotation.set(0, (Math.floor(work.current[n] / CYCLE) - q) * 1.9, 0);
        set(hm, i++, age >= 0 && dist < 6.1 && work.current[n] - q * CYCLE >= 0, 1.06);
      }
    });
    for (const m of [hm, bm, lm, xm, mm]) m.instanceMatrix.needsUpdate = true;
    for (const a of arms) if (a.current) a.current.instanceMatrix.needsUpdate = true;
    if (hm.instanceColor) hm.instanceColor.needsUpdate = true;
  });

  // Everything here moves every frame inside a fixed hall, so culling is off rather than kept in step.
  return (
    <group userData={{ dynamic: true }}>
      <instancedMesh ref={heads} args={[parts.head, undefined, HEADS]} frustumCulled={false} raycast={() => null}>
        <meshStandardMaterial vertexColors roughness={0.62} envMapIntensity={0.6} side={DoubleSide} />
      </instancedMesh>
      <instancedMesh ref={bases} args={[parts.base, undefined, LINE_N]} frustumCulled={false} raycast={() => null}>
        <meshStandardMaterial vertexColors {...surf("plastic")} />
      </instancedMesh>
      <instancedMesh ref={lids} args={[parts.lid, undefined, LINE_N]} frustumCulled={false} raycast={() => null} renderOrder={3}>
        <meshStandardMaterial vertexColors transparent opacity={0.28} depthWrite={false} {...surf("film")} />
      </instancedMesh>
      <instancedMesh ref={boxes} args={[parts.box, undefined, LINE_N]} frustumCulled={false} raycast={() => null} castShadow>
        <meshStandardMaterial vertexColors {...surf("cardboard")} />
      </instancedMesh>
      {/* The grader's mark under a flagged head */}
      <instancedMesh ref={marks} args={[undefined, undefined, LINE_N]} frustumCulled={false} raycast={() => null}>
        <cylinderGeometry args={[0.27, 0.27, 0.008, 20]} />
        <meshBasicMaterial color={C.amber} toneMapped={false} />
      </instancedMesh>
      {arms.map((r, i) => (
        <instancedMesh key={i} ref={r} args={[parts.arm[i], undefined, CELLS.length]} frustumCulled={false} raycast={() => null} castShadow receiveShadow>
          <meshStandardMaterial vertexColors {...surf("paint")} />
        </instancedMesh>
      ))}
    </group>
  );
}

/* Moving machine parts -------------------------------------------------- */

/** The grader's scan plane sweeping the bay, with a bright line where it meets the belt. */
function ScanBeam() {
  const beam = useRef<Group>(null);
  const dark = isDark();
  useFrame(({ clock }) => {
    if (beam.current) beam.current.position.x = 31 + Math.sin(clock.elapsedTime * 2.4) * 1.3;
  });
  return (
    <group ref={beam} userData={{ dynamic: true }} position={[31, 0, LINE_Z]}>
      <mesh position={[0, 1.27, 0]} renderOrder={4} raycast={() => null}>
        <boxGeometry args={[0.05, 0.84, 1.3]} />
        <meshBasicMaterial color="#5fb4ff" transparent opacity={dark ? 0.6 : 0.5} depthWrite={false} blending={dark ? AdditiveBlending : NormalBlending} toneMapped={false} />
      </mesh>
      <mesh position={[0, BELT + 0.006, 0]} raycast={() => null}>
        <boxGeometry args={[0.07, 0.012, 1.04]} />
        <meshBasicMaterial color="#a9d8ff" toneMapped={false} />
      </mesh>
    </group>
  );
}

/** Water in the flume: a rippling surface, and spray falling from the bars. */
function WashWater() {
  const spray = useRef<InstancedMesh>(null);
  const time = useRef({ value: 0 });
  const mat = useMemo(() => {
    const m = new MeshStandardMaterial({ color: "#6fb6e2", emissive: "#2f7fae", emissiveIntensity: 0.22, transparent: true, opacity: 0.78, roughness: 0.12, envMapIntensity: 1.4, depthWrite: false });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uWave = time.current;
      sh.vertexShader = `uniform float uWave;\n${sh.vertexShader
        .replace(
          "#include <beginnormal_vertex>",
          `vec2 wp = position.xz;
  vec3 objectNormal = normalize(vec3(
    -0.05 * (5.0 * cos(wp.x * 5.0 - uWave * 3.2) + 3.0 * cos(wp.x * 3.0 + wp.y * 7.0 + uWave * 2.1)),
    1.0,
    -0.05 * (7.0 * cos(wp.x * 3.0 + wp.y * 7.0 + uWave * 2.1) + 4.0 * cos(wp.y * 9.0 - uWave * 4.0))));`,
        )
        .replace("#include <begin_vertex>", "vec3 transformed = position + vec3(0.0, 0.018 * (sin(wp.x * 5.0 - uWave * 3.2) + sin(wp.x * 3.0 + wp.y * 7.0 + uWave * 2.1)), 0.0);")}`;
    };
    m.customProgramCacheKey = () => "wash-water";
    return m;
  }, []);
  // Fine enough for the ripples.
  const geo = useMemo(() => new PlaneGeometry(4.22, 2.1, 48, 12).rotateX(-Math.PI / 2), []);
  useEffect(
    () => () => {
      mat.dispose();
      geo.dispose();
    },
    [mat, geo],
  );
  const N = 75;
  useFrame(({ clock }) => {
    const t = clock.elapsedTime, m = spray.current;
    time.current.value = t;
    if (!m) return;
    for (let i = 0; i < N; i++) {
      const bar = i % 5, noz = Math.floor(i / 5) % 5, drop = Math.floor(i / 25);
      const f = (t * 2.2 + drop / 3 + bar * 0.17 + noz * 0.23) % 1;
      tmp.position.set(-1.8 + bar * 0.68 + Math.sin(i * 7.3) * 0.1 * f, 1.76 - f * 0.78, -0.6 + noz * 0.3 + Math.cos(i * 4.1) * 0.12 * f);
      tmp.rotation.set(0, 0, 0);
      tmp.scale.set(1 + f, 1 + f * 0.5, 1 + f);
      tmp.updateMatrix();
      m.setMatrixAt(i, tmp.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
  });
  return (
    <group userData={{ dynamic: true }} position={[43, 0, LINE_Z]}>
      <mesh geometry={geo} material={mat} position={[0, 0.98, 0]} renderOrder={2} raycast={() => null} />
      <instancedMesh ref={spray} args={[undefined, undefined, N]} frustumCulled={false} renderOrder={2} raycast={() => null}>
        <boxGeometry args={[0.016, 0.24, 0.016]} />
        <meshBasicMaterial color={isDark() ? "#b9dcef" : "#8cc4e4"} transparent opacity={0.45} depthWrite={false} />
      </instancedMesh>
    </group>
  );
}

/** Lidder platen, pressing on the beat. */
function SealHead() {
  const head = useRef<Mesh>(null);
  const geo = useMemo(() => {
    const k = new Kit(false), c = machinePalette();
    k.box("metal", c.steel, 1.46, 0.09, 1.1, 0, 0, 0, { r: 0.02 });
    k.box("metal", c.charcoal, 1.3, 0.07, 0.94, 0, -0.07, 0, { r: 0.015 });
    k.box("metal", c.luna, 0.5, 0.06, 0.4, 0, 0.09, 0, { r: 0.015 });
    k.cyl("metal", c.steelDark, 0.06, 0.5, 0, 0.36, 0, "y", 12);
    return k.solid();
  }, []);
  useEffect(() => () => geo.dispose(), [geo]);
  useFrame(({ clock }) => {
    if (head.current) head.current.position.y = 1.28 + Math.abs(Math.sin(clock.elapsedTime * 3.3)) * 0.32;
  });
  return (
    <mesh ref={head} geometry={geo} position={[SEAL_X, 1.3, LINE_Z]} userData={{ dynamic: true }} raycast={() => null}>
      <meshStandardMaterial vertexColors {...surf("metal")} metalness={0.4} />
    </mesh>
  );
}

/** Stretch wrapper: the load turns while the film carriage climbs the mast and comes back down. */
function Wrapper() {
  const load = useRef<Group>(null), car = useRef<Mesh>(null), film = useRef<Mesh>(null);
  const geo = useMemo(() => {
    const c = machinePalette(), a = new Kit(false), b = new Kit(false);
    pallet(a, c, 4, 1);
    a.bins.delete("glass");
    b.box("paint", c.charcoal, 0.3, 0.6, 0.4, 0, -0.3, 0, { r: 0.03 });
    b.cyl("paint", c.label, 0.11, 0.56, -0.24, 0, -0.06, "y", 16);
    b.cyl("paint", c.steel, 0.03, 0.62, -0.3, 0, 0.14, "y", 8);
    return { load: a.solid(), car: b.solid(), film: new BoxGeometry(1.48, 1, 1.48).translate(0, 0.5, 0) };
  }, []);
  useEffect(
    () => () => {
      geo.load.dispose();
      geo.car.dispose();
      geo.film.dispose();
    },
    [geo],
  );
  useFrame(({ clock }) => {
    const t = clock.elapsedTime, y = 0.55 + (0.5 - 0.5 * Math.cos(t * 0.35)) * 0.8;
    if (load.current) load.current.rotation.y = -t * 1.1;
    if (car.current) car.current.position.y = y;
    if (film.current) film.current.scale.y = y - 0.05;
  });
  return (
    <group userData={{ dynamic: true }} position={[WRAP[0], 0, WRAP[1]]}>
      <group ref={load} position={[0, 0.09, 0]}>
        {/* No shadow of its own: it turns all day, and each few degrees would redraw every shadow on the campus. */}
        <mesh geometry={geo.load} receiveShadow raycast={() => null}>
          <meshStandardMaterial vertexColors {...surf("cardboard")} />
        </mesh>
        {/* Film already on the load: everything the carriage has passed. */}
        <mesh ref={film} position={[0, 0.15, 0]} geometry={geo.film} renderOrder={3} raycast={() => null}>
          <meshStandardMaterial color="#e6eef3" transparent opacity={0.2} depthWrite={false} {...surf("film")} />
        </mesh>
      </group>
      <mesh ref={car} geometry={geo.car} position={[1.0, 1, 0]} raycast={() => null}>
        <meshStandardMaterial vertexColors {...surf("paint")} />
      </mesh>
    </group>
  );
}

const CONTACT: Pad[] = [
  { x: 30, z: LINE_Z, w: 53.6, d: 1.1, spread: 0.7 },
  ...CELLS.map((c) => ({ x: c.x, z: c.z, w: 3.8, d: 3.8, spread: 0.7 })),
  { x: 5.5, z: -7.6, w: 4, d: 2.2, spread: 0.7 },
  { x: 10.3, z: -9.7, w: 8.6, d: 0.7, spread: 0.5 },
  { x: 5.1, z: -26.8, w: 2.9, d: 1.6, spread: 0.6 },
  { x: 16, z: -24.4, w: 2.9, d: 0.5, spread: 0.6 },
  { x: 31, z: LINE_Z, w: 3.5, d: 2.1, spread: 0.8 },
  { x: 31.5, z: -26.5, w: 6, d: 4, spread: 0.8 },
  { x: 43, z: LINE_Z, w: 4.3, d: 2.3, spread: 0.8 },
  { x: SEAL_X, z: LINE_Z, w: 3.2, d: 2.2, spread: 0.8 },
  ...[[53.5, -11], [55.5, -11], [53.5, -13.2], WRAP, [41.6, -27.4], [44, -27.4], [46.4, -27.4]].map(([x, z]) => ({ x, z, w: 1.5, d: 1.5, spread: 0.6 })),
];

/** Light on the lab floor and worktops, and under the grader's cameras. */
const SPILL: Pad[] = [
  { x: 31.5, z: -26.9, y: 0.1, w: 3.6, d: 1.4, spread: 1.0, color: "#fff4e2", k: 0.5 },
  { x: 30.4, z: -24.95, y: 0.98, w: 3.0, d: 0.3, spread: 0.3, color: "#fff4e2", k: 0.7 },
  { x: 30.3, z: -27.25, y: 0.93, w: 2.2, d: 0.4, spread: 0.2, color: "#fff4e2", k: 0.6 },
  { x: 31, z: LINE_Z, y: 0.87, w: 2.8, d: 0.6, spread: 0.3, color: "#dcecff", k: 0.6 },
];

/** Invisible box that takes the clicks for a machine (its drawing is merged with the rest of the hall). */
function Hit({ size, at = [0, 0, 0] }: { size: [number, number, number]; at?: [number, number, number] }) {
  return (
    <mesh position={[at[0], at[1] + size[1] / 2, at[2]]} visible={false}>
      <boxGeometry args={size} />
    </mesh>
  );
}

export function HarvestToPack() {
  return (
    <group>
      <KitMeshes build={build} />
      <GlowPads pads={CONTACT} mode="shade" />
      <GlowPads pads={SPILL} strength={0.7} />
      <Product />
      <ScanBeam />
      <WashWater />
      <SealHead />
      <Wrapper />

      {CELLS.map((c) => (
        <Pickable key={c.id} id={c.id} position={[c.x, 0, c.z]}>
          <StatusLight id={c.id} position={[1.88, 2.52, 1.9]} />
          <Hit size={[3.8, 2.6, 3.8]} />
        </Pickable>
      ))}
      <Pickable id="CUT-01">
        <Hit size={[X1 - X0 + 0.8, 1.1, 1.3]} at={[(X0 + X1) / 2, 0, LINE_Z]} />
        <Hit size={[1.4, 2.3, 1.6]} at={[11.4, 0, LINE_Z]} />
        {CELLS.map((c) => (
          <Hit key={c.id} size={[0.7, 1.2, 4.6]} at={[c.x + PLACE[0], 0, -18.2]} />
        ))}
      </Pickable>
      <Pickable id="QA-01" position={[25.5, 0, LINE_Z]}>
        <StatusLight id="QA-01" position={[1.1, 1.56, 0.66]} />
        <Hit size={[2.4, 2.0, 1.8]} />
      </Pickable>
      <Pickable id="QA-02" position={[31, 0, LINE_Z]}>
        <StatusLight id="QA-02" position={[1.4, 2.56, 0.6]} />
        <Hit size={[3.6, 2.4, 2.2]} />
      </Pickable>
      <Pickable id="QA-03" position={[31.5, 0, -26.5]}>
        <StatusLight id="QA-03" position={[2.6, 2.92, 1.6]} />
        <Hit size={[6, 2.6, 4]} />
      </Pickable>
      <Pickable id="WASH-01" position={[43, 0, LINE_Z]}>
        <StatusLight id="WASH-01" position={[1.68, 2.46, -0.55]} />
        <Hit size={[4.3, 2.1, 2.6]} />
      </Pickable>
      <Pickable id="SEAL-01" position={[SEAL_X, 0, LINE_Z]}>
        <StatusLight id="SEAL-01" position={[1.3, 2.78, -0.6]} />
        <Hit size={[3.3, 2.5, 2.3]} />
      </Pickable>
    </group>
  );
}
