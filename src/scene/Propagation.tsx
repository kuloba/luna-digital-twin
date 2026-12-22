import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { Color, type InstancedMesh, MeshStandardMaterial, Object3D } from "three";
import { isDark } from "@/lib/theme";
import { GlowPads, type Pad } from "./glow";
import { archOutline, beaconPole, cabinet, conveyor, Kit, KitMeshes, machinePalette, type Pal, rrect, screen } from "./machine-kit";
import { Pickable, StatusLight } from "./primitives";
import { surf } from "./surfaces";

const tmp = new Object3D();
const tint = new Color();

/** Seeding line centre, and where trays enter and leave it. */
const LINE_X = -54.5;
const Z0 = -27.5;
const Z1 = -8.6;
const BELT = 0.86;
/** Stations along the line. */
const FILL = -24.3, DIB = -21.4, SOW = -19, COVER = -16.4, WATER = -14.1, SPROUT = -12.4;

const CHAMBERS = [0, 1, 2].map((i) => ({ id: `GERM-0${i + 1}`, x: -45.5, z: -25 + i * 7.4 }));
/** Rack rows inside a chamber (z), bays (x) and shelf heights. */
const ROWS = [-1.75, 1.75];
const BAYS = [-2.05, -0.75, 0.55, 1.85];
const SHELVES = [0.32, 0.78, 1.24, 1.7, 2.16];
/** Tray trolleys parked in the aisle, facing the chambers. */
const TROLLEYS: [number, number][] = [[-50.7, -21.4], [-50.7, -14.6]];

function seedingLine(k: Kit, c: Pal) {
  // Four conveyor sections with transfer gaps, turned to run along +z.
  for (const [a, b] of [[Z0 - 0.4, -22.9], [-22.86, -17.8], [-17.76, -12.9], [-12.86, Z1 + 0.6]] as const) k.at(LINE_X, 0, a, -Math.PI / 2, () => conveyor(k, c, b - a, { w: 1.16, y: BELT, drip: a > -18 && a < -17 }));
  const at = (z: number, fn: () => void) => k.at(LINE_X, 0, z, 0, fn);
  /** Uprights either side of the belt, shared by every bridge machine. */
  const posts = (h: number, dz: number, w = 0.07) => {
    for (const x of [-0.72, 0.72])
      for (const z of [-dz, dz]) {
        k.box("metal", c.steel, w, h, w, x, 0.05, z, { r: 0.014 });
        k.box("metal", c.steelDark, 0.14, 0.02, 0.14, x, 0.04, z, { r: 0 });
      }
  };

  // Tray de-nester: a stack of empty trays between guides.
  at(Z0 + 0.1, () => {
    posts(1.95, 0.42);
    k.box("paint", c.body, 1.6, 0.16, 1, 0, 1.0, 0, { r: 0.04 });
    k.box("metal", c.steel, 1.5, 0.05, 0.06, 0, 1.92, -0.42);
    k.box("metal", c.steel, 1.5, 0.05, 0.06, 0, 1.92, 0.42);
    for (let i = 0; i < 11; i++) k.box("plastic", i % 2 ? c.black : c.charcoal, 1.02 - (i % 2) * 0.03, 0.05, 0.6, 0, 1.17 + i * 0.054, 0, { r: 0.01 });
  });

  // Substrate filler: bulk bag on a gantry over a hopper, fed onto the trays below.
  at(FILL, () => {
    posts(2.9, 0.62, 0.09);
    for (const z of [-0.62, 0.62]) k.box("metal", c.steel, 1.56, 0.09, 0.09, 0, 2.86, z);
    for (const x of [-0.72, 0.72]) k.box("metal", c.steel, 0.09, 0.09, 1.3, x, 2.86, 0);
    k.box("plastic", c.bag, 1.06, 0.92, 1.02, 0, 1.86, 0, { r: 0.14 });
    k.turn("plastic", c.bag, [[0.16, -0.14], [0.5, 0.06]], 0, 1.82, 0, "y", 14);
    for (const x of [-0.42, 0.42]) for (const z of [-0.4, 0.4]) k.hose("plastic", c.bag, [[x, 2.7, z], [x * 1.25, 2.92, z * 1.3], [x * 1.05, 2.72, z * 1.12]], 0.024, 4, 3);
    k.box("plastic", c.label, 0.5, 0.34, 0.006, 0, 2.18, -0.516, { r: 0 });
    // Hopper, then the filling head and its levelling brush.
    k.turn("metal", c.steel, [[0.3, 1.18], [0.74, 1.62], [0.76, 1.7], [0.72, 1.7]], 0, 0, 0, "y", 4, { ry: Math.PI / 4 });
    k.extrude("paint", c.body, archOutline(1.5, 0.62, 0.12, 0.09), 1.05, 0, 1.17, 0);
    k.box("paint", c.panel, 0.03, 0.3, 0.7, 0.755, 1.08, 0, { r: 0.012 });
    k.cyl("plastic", c.charcoal, 0.1, 1.0, 0, 1.0, 0.68, "x", 10);
    k.cyl("paint", c.charcoal, 0.085, 0.26, 0.82, 1.3, 0.3, "y", 10);
    k.hose("plastic", c.black, [[0.82, 1.4, 0.3], [0.9, 1.9, 0.5], [0.76, 2.5, 0.62]], 0.018);
    k.at(0.79, 1.42, -0.42, Math.PI / 2, () => screen(k, c, 0.34, 0.26, 2));
  });

  // Dibbler: a pin plate on two guide rods.
  at(DIB, () => {
    k.extrude("paint", c.body, archOutline(1.62, 1.0, 0.16, 0.1), 0.5, 0, 1.32, 0);
    for (const x of [-0.76, 0.76]) k.box("paint", c.body, 0.1, 0.8, 0.5, x, 0.05, 0, { r: 0.02 });
    k.box("metal", c.steelDark, 1.1, 0.06, 0.4, 0, 1.2, 0);
    for (const x of [-0.4, 0, 0.4]) k.cyl("metal", c.steel, 0.03, 0.5, x, 1.45, 0, "y", 8);
    for (let i = 0; i < 9; i++) k.cyl("metal", c.steel, 0.014, 0.1, -0.44 + i * 0.11, 1.15, -0.14, "y", 5, 0.02);
    k.cyl("paint", c.charcoal, 0.1, 0.3, 0, 1.98, 0, "y", 12);
  });

  // Drum seeder: the drum turns over the tray under a clear seed hopper.
  at(SOW, () => {
    for (const x of [-0.78, 0.78]) {
      k.extrude("paint", c.body, rrect(1.15, 1.6, [0.03, 0.03, 0.3, 0.3], 5), 0.12, x, 0.85, 0, { ry: Math.PI / 2 });
      k.cyl("paint", c.charcoal, 0.2, 0.05, x * 1.09, 1.28, 0, "x", 18);
    }
    k.cyl("metal", c.steel, 0.3, 1.42, 0, 1.28, 0, "x", 20);
    for (let i = 0; i < 6; i++) for (let j = 0; j < 9; j++) k.box("plastic", c.black, 0.02, 0.02, 0.02, -0.56 + j * 0.14, 1.27 + Math.sin(i * 0.7 - 2.2) * -0.3, Math.cos(i * 0.7 - 2.2) * -0.3, { r: 0 });
    // Seed hopper with a pale charge of seed.
    k.extrude("metal", c.steel, [[-0.1, 0], [0.1, 0], [0.3, 0.34], [-0.3, 0.34]], 1.3, 0, 1.6, 0, { ry: Math.PI / 2 });
    k.box("plastic", c.wood, 1.2, 0.02, 0.46, 0, 1.93, 0, { r: 0 });
    k.box("paint", c.charcoal, 1.62, 0.04, 0.05, 0, 1.62, -0.5);
    k.at(0.9, 1.62, -0.34, 0.9, () => screen(k, c, 0.4, 0.3, 3));
    k.box("metal", c.steel, 0.04, 0.8, 0.04, 0.86, 0.75, -0.36);
    beaconPole(k, c, 0.78, 1.6, 2.04, 0.38);
    k.hose("plastic", c.black, [[-0.86, 1.28, 0.1], [-1.02, 1.0, 0.25], [-0.98, 0.4, 0.45], [-0.8, 0.1, 0.5]], 0.03);
  });

  // Coverer: a narrow vermiculite hopper with a metering roller.
  at(COVER, () => {
    posts(1.3, 0.24);
    k.extrude("metal", c.steel, [[-0.12, 0], [0.12, 0], [0.36, 0.42], [0.36, 0.52], [-0.36, 0.52], [-0.12 - 0.24, 0.42]], 1.36, 0, 1.24, 0, { ry: Math.PI / 2 });
    k.box("plastic", c.bag, 1.24, 0.02, 0.6, 0, 1.755, 0, { r: 0 });
    k.cyl("metal", c.steelDark, 0.09, 1.2, 0, 1.16, 0, "x", 10);
    k.box("paint", c.charcoal, 0.16, 0.2, 0.2, 0.8, 1.06, 0, { r: 0.03 });
  });

  // Watering bridge: spray bars under a clear hood, hoses from a small pump.
  at(WATER, () => {
    posts(1.62, 0.62, 0.06);
    k.box("metal", c.steel, 1.56, 0.05, 1.32, 0, 1.64, 0, { r: 0.015 });
    for (const z of [-0.42, 0, 0.42]) {
      k.cyl("metal", c.steel, 0.028, 1.3, 0, 1.52, z, "x", 8);
      for (let i = 0; i < 6; i++) k.cyl("plastic", c.charcoal, 0.02, 0.06, -0.5 + i * 0.2, 1.47, z, "y", 5, 0.03);
      k.box("glass", "#b9dcef", 1.06, 0.5, 0.02, 0, 0.94, z, { r: 0, a: 0.32 });
    }
    k.box("glass", c.glass, 0.012, 0.62, 1.2, 0.76, 1.0, 0, { r: 0, a: 0.16 });
    k.box("glass", c.glass, 1.5, 0.62, 0.012, 0, 1.0, -0.66, { r: 0, a: 0.1 });
    k.box("paint", c.body, 0.34, 0.42, 0.5, 0.92, 0.05, 0, { r: 0.04 });
    k.cyl("paint", c.charcoal, 0.1, 0.32, 0.92, 0.58, -0.02, "z", 12);
    k.hose("plastic", c.charcoal, [[0.92, 0.6, 0.18], [1.02, 1.1, 0.3], [0.86, 1.6, 0.2], [0.6, 1.54, 0]], 0.026);
  });

  // Out-feed lift that hands trays to the robots.
  at(Z1 + 0.05, () => {
    posts(2.1, 0.55, 0.09);
    k.box("paint", c.body, 1.62, 0.3, 1.24, 0, 2.06, 0, { r: 0.05 });
    k.box("paint", c.panel, 1.5, 0.78, 0.05, 0, 0.08, 0.58, { r: 0.015 });
    k.box("metal", c.steelDark, 1.2, 0.05, 0.9, 0, 0.8, 0);
    for (let i = 0; i < 4; i++) k.box("plastic", c.black, 1.02, 0.05, 0.6, 0, 1.24 + i * 0.2, 0, { r: 0.01 });
    k.box("glass", c.glass, 0.012, 1.1, 1.0, 0.75, 0.92, 0, { r: 0, a: 0.14 });
  });
  // Line controls stand on the wall side.
  k.at(-56.9, 0, -20.6, Math.PI / 2, () => cabinet(k, c, 1.1, 1.7, 0.45, 4));
}

function chamber(k: Kit, c: Pal) {
  const W = 6, D = 5.2, H = 2.72;
  // Insulated floor tray, back walls and a lipped roof.
  k.box("paint", c.trim, W, 0.1, D, 0, 0, 0, { r: 0.02 });
  k.box("paint", c.body, 0.1, H, D, -W / 2 + 0.05, 0.1, 0, { r: 0.02 });
  k.box("paint", c.body, W, H, 0.1, 0, 0.1, D / 2 - 0.05, { r: 0.02 });
  k.box("paint", c.body, W + 0.06, 0.2, D + 0.06, 0, H + 0.02, 0, { r: 0.05 });
  for (const x of [-1, 1]) k.box("paint", c.trim, 0.02, 0.012, D, x, H + 0.214, 0, { r: 0 }); // roof panel joints
  k.box("paint", c.panel, 0.7, 0.07, 0.7, 1.7, H + 0.21, 1.5, { r: 0.03 });
  k.cyl("metal", c.steel, 0.12, 0.3, 1.7, H + 0.4, 1.5, "y", 14);
  k.cyl("metal", c.steelDark, 0.2, 0.05, 1.7, H + 0.58, 1.5, "y", 14, 0.06);
  // North side: a header, a sill and three double-glazed windows.
  const n = -D / 2 + 0.06;
  k.box("paint", c.body, W, 0.26, 0.12, 0, 0.1, n);
  k.box("paint", c.body, W, 0.2, 0.12, 0, H - 0.18, n);
  for (const x of [-2.94, -1.0, 1.0, 2.94]) k.box("paint", c.body, 0.13, H - 0.1, 0.13, x, 0.1, n, { r: 0.03 });
  for (const x of [-1.97, 0, 1.97]) {
    k.box("paint", c.charcoal, 1.84, 0.03, 0.05, x, 0.37, n - 0.03, { r: 0 });
    k.box("paint", c.charcoal, 1.84, 0.03, 0.05, x, H - 0.21, n - 0.03, { r: 0 });
    k.box("glass", c.glass, 1.82, H - 0.6, 0.012, x, 0.4, n, { r: 0, a: 0.13 });
  }
  // Door end: two glazed leaves with gaskets and pull bars, and the control panel beside them.
  k.at(W / 2 - 0.05, 0, 0, Math.PI / 2, () => {
    k.box("paint", c.body, D, 0.34, 0.12, 0, H - 0.3, 0);
    for (const x of [-2.53, 2.53]) k.box("paint", c.body, 0.14, H, 0.12, x, 0.1, 0);
    k.box("paint", c.body, 1.1, H - 0.4, 0.1, -1.95, 0.1, 0, { r: 0.02 });
    k.box("paint", c.body, 1.1, H - 0.4, 0.1, 1.95, 0.1, 0, { r: 0.02 });
    for (const s of [-1, 1]) {
      const x = s * 0.7;
      k.box("plastic", c.black, 1.38, 2.3, 0.03, x, 0.12, 0.05, { r: 0.01 }); // gasket
      for (const e of [-0.62, 0.62]) k.box("paint", c.panel, 0.12, 2.24, 0.07, x + e, 0.15, 0.085, { r: 0.025 });
      for (const y of [0.15, 1.15, 2.21]) k.box("paint", c.panel, 1.34, y > 1 && y < 2 ? 0.1 : 0.18, 0.07, x, y, 0.085, { r: 0.025 });
      k.box("glass", "#dff3d2", 1.14, 1.98, 0.012, x, 0.28, 0.1, { r: 0, a: 0.2 });
      k.cyl("metal", c.steel, 0.02, 0.7, x - s * 0.58, 1.25, 0.18, "y", 8);
      for (const y of [0.95, 1.55]) k.box("metal", c.steel, 0.03, 0.03, 0.1, x - s * 0.58, y, 0.12, { r: 0 });
      for (const y of [0.4, 1.9]) k.box("metal", c.steelDark, 0.06, 0.16, 0.05, x + s * 0.7, y, 0.12, { r: 0.01 });
    }
    k.at(1.95, 1.5, 0.08, 0, () => screen(k, c, 0.5, 0.36, 5));
    k.box("paint", c.charcoal, 0.3, 0.42, 0.08, 1.95, 0.8, 0.07, { r: 0.02 });
  });
  // Condensing unit and pipework on the roof.
  k.box("paint", c.panel, 1.5, 0.5, 1.0, -1.6, H + 0.26, 0.9, { r: 0.05 });
  for (const x of [-1.95, -1.25]) {
    k.cyl("paint", c.charcoal, 0.29, 0.03, x, H + 0.775, 0.9, "y", 18);
    for (let i = 0; i < 3; i++) k.box("metal", c.steelDark, 0.54, 0.012, 0.03, x, H + 0.79, 0.9, { r: 0, ry: (i * Math.PI) / 3 });
    k.cyl("metal", c.steel, 0.06, 0.03, x, H + 0.8, 0.9, "y", 8);
  }
  for (let i = 0; i < 6; i++) k.box("plastic", c.charcoal, 1.3, 0.025, 0.012, -1.6, H + 0.32 + i * 0.065, 0.395, { r: 0 });
  for (const z of [0.75, 0.95]) k.hose("metal", c.steelDark, [[-0.86, H + 0.42, z], [-0.4, H + 0.42, z], [0.3, H + 0.3, z], [0.5, H + 0.2, z]], 0.03, 5, 3);
  k.cyl("paint", c.charcoal, 0.19, 0.04, 2.4, H + 0.24, -2, "y", 14);

  // Lit racks: uprights, wire shelves and a light bar over each shelf.
  for (const z of ROWS) {
    for (const x of [-2.72, -1.4, -0.1, 1.2, 2.52]) for (const e of [-0.3, 0.3]) k.box("metal", c.steel, 0.035, 2.42, 0.035, x, 0.1, z + e, { r: 0 });
    for (const y of SHELVES) {
      k.box("metal", c.steelDark, 5.24, 0.025, 0.62, -0.1, y - 0.03, z, { r: 0 });
      k.box("glow", c.lamp, 5.0, 0.022, 0.05, -0.1, y + 0.37, z - 0.1, { r: 0 });
    }
  }
  k.cyl("metal", c.steel, 0.14, 0.05, 2, H - 0.05, 0, "y", 12);
}

function trolley(k: Kit, c: Pal) {
  for (const x of [-0.33, 0.33]) for (const z of [-0.62, 0.62]) {
    k.box("metal", c.steel, 0.035, 1.75, 0.035, x, 0.16, z, { r: 0 });
    k.cyl("plastic", c.black, 0.07, 0.04, x, 0.07, z, "x", 10);
  }
  for (const y of [0.18, 0.58, 0.98, 1.38, 1.78]) k.box("metal", c.steelDark, 0.68, 0.03, 1.28, 0, y, 0, { r: 0 });
}

const build = (k: Kit, c: Pal) => {
  seedingLine(k, c);
  for (const g of CHAMBERS) k.at(g.x, 0, g.z, 0, () => chamber(k, c));
  for (const [x, z] of TROLLEYS) k.at(x, 0, z, 0, () => trolley(k, c));
};

/* Trays ---------------------------------------------------------------- */

const COLS = 9, RANKS = 5;
const cellAt = (i: number, j: number): [number, number] => [((i + 0.5) / COLS - 0.5) * 0.94, ((j + 0.5) / RANKS - 0.5) * 0.52];

/** A seedling: a stem and two broad seed leaves, a few triangles each. */
function sprout(k: Kit, x: number, z: number, n: number, h: number) {
  const a = n * 2.4, r = 0.034 + 0.01 * Math.sin(n * 5.1);
  for (const s of [0, Math.PI]) k.turn("plastic", n % 3 ? "#7fc254" : "#96d168", [[r, 0.012], [0, 0]], x + Math.cos(a + s) * r * 0.8, h, z + Math.sin(a + s) * r * 0.8, "y", 5);
  k.turn("plastic", "#a9cf82", [[0.006, 0], [0.005, h]], x, 0, z, "y", 3);
}

function useTrayParts() {
  const parts = useMemo(() => {
    const c = machinePalette();
    const shell = new Kit(false), soil = new Kit(false), green = new Kit(false), racked = new Kit(false);
    shell.box("plastic", c.black, 1.0, 0.02, 0.58, 0, 0, 0, { r: 0 });
    for (const z of [-0.28, 0.28]) shell.box("plastic", c.charcoal, 1.0, 0.075, 0.025, 0, 0, z, { r: 0.006 });
    for (const x of [-0.49, 0.49]) shell.box("plastic", c.charcoal, 0.025, 0.075, 0.58, x, 0, 0, { r: 0.006 });
    for (let i = 1; i < COLS; i++) shell.box("plastic", c.charcoal, 0.012, 0.062, 0.54, (i / COLS - 0.5) * 0.94, 0, 0, { r: 0 });
    for (let j = 1; j < RANKS; j++) shell.box("plastic", c.charcoal, 0.95, 0.062, 0.012, 0, 0, (j / RANKS - 0.5) * 0.52, { r: 0 });
    for (let i = 0; i < COLS; i++)
      for (let j = 0; j < RANKS; j++) {
        const [x, z] = cellAt(i, j);
        soil.turn("plastic", c.soil, [[0.058, 0.052], [0, 0.068]], x, 0, z, "y", 4, { ry: Math.PI / 4 });
        green.at(0, 0.055, 0, 0, () => sprout(green, x, z, i * RANKS + j, 0.07 + 0.02 * Math.sin(i * 3.1 + j * 1.7)));
      }
    // Rack trays are seen through glass and in number: same look, a tenth of the triangles.
    racked.box("plastic", c.charcoal, 0.6, 0.05, 0.54, 0, 0, 0, { r: 0 });
    racked.box("plastic", c.soil, 0.56, 0.004, 0.5, 0, 0.049, 0, { r: 0 });
    for (let i = 0; i < 6; i++)
      for (let j = 0; j < 4; j++) {
        const n = i * 4 + j, x = -0.23 + i * 0.092 + (j % 2) * 0.02, z = -0.18 + j * 0.12;
        racked.turn("plastic", n % 3 ? "#5da53c" : "#79bd52", [[0.055, 0.02], [0, 0]], x, 0.1 + 0.02 * Math.sin(n * 2.3), z, "y", 4, { rx: Math.sin(n) * 0.25 });
      }
    return { shell: shell.solid(), soil: soil.solid(), green: green.solid(), racked: racked.solid() };
  }, []);
  useEffect(() => () => Object.values(parts).forEach((g) => g.dispose()), [parts]);
  return parts;
}

const RACKED = CHAMBERS.flatMap((g, ci) =>
  ROWS.flatMap((z) => BAYS.flatMap((x) => [-0.32, 0.32].flatMap((e) => SHELVES.map((y, s) => ({ x: g.x + x + e, y, z: g.z + z, chamber: ci, s }))))),
).concat(TROLLEYS.flatMap(([x, z]) => [0.21, 0.61, 1.01, 1.41, 1.81].flatMap((y, s) => [-0.31, 0.31].map((e) => ({ x, y, z: z + e, chamber: 3, s })))));

/** Seedlings on the racks. The third chamber is in its dark phase, so its trays are lit less and stand shorter. */
function RackTrays({ geo }: { geo: ReturnType<typeof useTrayParts>["racked"] }) {
  const ref = useRef<InstancedMesh>(null);
  const mat = useMemo(() => {
    const m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.7 });
    // The light bars above each shelf, as light the leaves give back; costs no real lights.
    const k = isDark() ? "0.32" : "0.08";
    m.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * ${k};`);
    };
    m.customProgramCacheKey = () => `rack-lit-${k}`;
    return m;
  }, []);
  useEffect(() => () => mat.dispose(), [mat]);
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    RACKED.forEach((t, i) => {
      tmp.position.set(t.x, t.y, t.z);
      tmp.rotation.set(0, t.chamber === 3 ? Math.PI / 2 : i % 2 ? Math.PI : 0, 0);
      tmp.scale.set(1, t.chamber === 2 ? 0.7 : 0.9 + 0.5 * Math.abs(Math.sin(i * 1.7)), 1);
      tmp.updateMatrix();
      m.setMatrixAt(i, tmp.matrix);
      m.setColorAt(i, tint.setScalar(t.chamber === 2 ? 0.55 : 1));
    });
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.computeBoundingSphere();
  }, [geo]);
  return <instancedMesh ref={ref} args={[geo, mat, RACKED.length]} raycast={() => null} userData={{ dynamic: true }} />;
}

const N = 14;
/** Trays on the line: empty cells, filled at the hopper, sprouting past the watering bridge. */
function LineTrays({ parts }: { parts: ReturnType<typeof useTrayParts> }) {
  const refs = [useRef<InstancedMesh>(null), useRef<InstancedMesh>(null), useRef<InstancedMesh>(null)];
  useFrame(({ clock }) => {
    const len = Z1 - Z0;
    for (let i = 0; i < N; i++) {
      const z = Z0 + ((clock.elapsedTime * 0.9 + (i * len) / N) % len);
      const grown = Math.min(1, Math.max(0, (z - SPROUT) / 2));
      for (let p = 0; p < 3; p++) {
        const m = refs[p].current;
        if (!m) continue;
        const on = p === 0 || (p === 1 ? z > FILL : grown > 0);
        tmp.position.set(LINE_X, BELT, z);
        tmp.rotation.set(0, 0, 0);
        tmp.scale.set(on ? 1 : 0, !on ? 0 : p === 2 ? 0.25 + grown * 1.05 : 1, on ? 1 : 0);
        tmp.updateMatrix();
        m.setMatrixAt(i, tmp.matrix);
      }
    }
    for (const r of refs) if (r.current) r.current.instanceMatrix.needsUpdate = true;
  });
  return (
    <group userData={{ dynamic: true }}>
      {[parts.shell, parts.soil, parts.green].map((g, i) => (
        // They move every frame and never leave the line: skip culling rather than keep a sphere in step.
        <instancedMesh key={i} ref={refs[i]} args={[g, undefined, N]} frustumCulled={false} raycast={() => null}>
          <meshStandardMaterial vertexColors {...surf(i === 1 ? "soil" : "plastic")} />
        </instancedMesh>
      ))}
    </group>
  );
}

export function Propagation() {
  const parts = useTrayParts();
  const shadePads = useMemo<Pad[]>(
    () => [
      { x: LINE_X, z: -18, w: 1.6, d: 19.6, spread: 0.8, k: 1 },
      ...CHAMBERS.map((g) => ({ x: g.x, z: g.z, w: 6, d: 5.2, spread: 0.9 })),
      ...TROLLEYS.map(([x, z]) => ({ x, z, w: 0.7, d: 1.3, spread: 0.5 })),
    ],
    [],
  );
  const lightPads = useMemo<Pad[]>(
    () =>
      CHAMBERS.flatMap((g, i) => {
        const k = i === 2 ? 0.12 : 0.4;
        return [
          { x: g.x, z: g.z - 3, w: 4.6, d: 0.3, spread: 1.1, color: "#f3f0e4", k },
          { x: g.x + 3.4, z: g.z, w: 0.3, d: 2.2, spread: 1.1, color: "#f3f0e4", k },
        ];
      }),
    [],
  );
  return (
    <group>
      <KitMeshes build={build} />
      <GlowPads pads={shadePads} mode="shade" />
      <GlowPads pads={lightPads} strength={0.5} />
      <RackTrays geo={parts.racked} />
      <LineTrays parts={parts} />
      <Pickable id="SEED-01" position={[LINE_X, 0, 0]}>
        <StatusLight id="SEED-01" position={[0.78, 2.1, SOW + 0.38]} />
        <mesh position={[0, 0.9, -18]} visible={false}>
          <boxGeometry args={[2, 1.8, 20]} />
        </mesh>
        <mesh position={[0, 2.3, FILL]} visible={false}>
          <boxGeometry args={[1.7, 1.3, 1.5]} />
        </mesh>
      </Pickable>
      {CHAMBERS.map((g) => (
        <Pickable key={g.id} id={g.id} position={[g.x, 0, g.z]}>
          <StatusLight id={g.id} position={[2.4, 3.06, -2]} />
          <mesh position={[0, 1.5, 0]} visible={false}>
            <boxGeometry args={[6, 3, 5.2]} />
          </mesh>
        </Pickable>
      ))}
    </group>
  );
}
