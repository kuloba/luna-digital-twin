import type { BufferGeometry } from "three";
import { C, isDark, shade } from "@/lib/theme";
import { TOWER_ROWS, TOWER_SIZE, TOWER_TIERS, TOWER_TIER_HEIGHT, towerZ } from "@/sim/layout";
import { Kit } from "./kit";

/**
 * The vertical farm's hardware: one tower's rack, trays, grow lights, plumbing
 * and lettering. Tower space: origin on the floor at the tower's centre, +x the
 * service side (valves, screen), metres. Built per theme, because the paint is.
 */

const [W, , D] = TOWER_SIZE;
const X = W / 2 - 0.03;
const Z = D / 2 - 0.03;
/** Underside of a tier's tray. */
export const trayY = (tier: number) => 0.17 + tier * TOWER_TIER_HEIGHT;
/** Where plants stand, above the tray's underside. */
export const BED = 0.075;
/** Grow light height above the tray's underside. */
const LAMP = 0.63;
/** Light bars across a tier: the outer two sit right at the edge, where their glow shows under the shelf above. */
const LAMP_X = [-0.6, 0, 0.6];
/** Clear width and length of the growing bed. */
export const BED_W = W - 0.2;
export const BED_D = D - 0.16;
const TOP = TOWER_SIZE[1] - 0.12;
const PITCH = towerZ(1) - towerZ(0);

export interface TowerPalette {
  metal: string;
  metalDeep: string;
  fixture: string;
  tray: string;
  raft: string;
  pvc: string;
  box: string;
  rubber: string;
}
export function towerPalette(): TowerPalette {
  const dark = isDark();
  return {
    metal: dark ? "#b4bbc3" : "#c3cad2",
    metalDeep: dark ? "#737b85" : "#8b95a1",
    fixture: dark ? "#8a929b" : "#a7b0ba",
    tray: dark ? "#c4c9cf" : "#f4f6f8",
    raft: dark ? "#4c5157" : "#a9b0b6",
    pvc: shade("#cdd4db", 0.42),
    box: shade("#e6eaee", 0.45),
    rubber: "#22262b",
  };
}

/** Uprights, beams, end-frame bracing, feet, and the light bars' aluminium backs. */
export function rackGeometry(p: TowerPalette, far: boolean): BufferGeometry {
  const k = new Kit();
  if (far) {
    for (const x of [-X, X]) for (const z of [-Z, Z]) k.box([0.07, TOP, 0.07], [x, TOP / 2, z], p.metal);
    for (const x of [-X, X]) k.box([0.06, 0.07, D], [x, TOP, 0], p.metal);
    for (const x of LAMP_X) k.box([0.16, 0.04, D - 0.2], [x, trayY(TOWER_TIERS - 1) + LAMP + 0.03, 0], p.fixture);
    return k.build();
  }
  const foot = 0.06;
  for (const x of [-X, X])
    for (const z of [-Z, Z]) {
      k.box([0.05, TOP - foot, 0.05], [x, (TOP + foot) / 2, z], p.metal);
      // Levelling foot: a threaded stud on a round pad.
      k.pipe([x, 0.02, z], [x, foot, z], 0.014, p.metalDeep, 6);
      k.pipe([x, 0.045, z], [x, 0.065, z], 0.05, p.rubber, 8, true);
    }
  for (let t = 0; t < TOWER_TIERS; t++) {
    const y = trayY(t);
    // Side rails carry the tray; cross beams tie the end frames.
    for (const x of [-X, X]) k.box([0.03, 0.055, D - 0.1], [x, y - 0.03, 0], p.metal);
    for (const z of [-Z, Z]) k.box([W - 0.1, 0.045, 0.03], [0, y - 0.03, z], p.metal);
    // Zigzag bracing on the two end frames, turned around at every tier.
    const s = t % 2 ? 1 : -1;
    for (const z of [-Z - 0.018, Z + 0.018]) k.pipe([-X * s, y - 0.02, z], [X * s, Math.min(TOP, y + TOWER_TIER_HEIGHT - 0.04), z], 0.0085, p.metalDeep, 4);
    // Light bars hang on two hangers.
    const ly = y + LAMP;
    for (const z of [-0.62, 0.62]) k.box([W - 0.1, 0.022, 0.03], [0, ly + 0.045, z], p.metalDeep);
    for (const x of LAMP_X) {
      k.box([0.075, 0.026, D - 0.26], [x, ly + 0.02, 0], p.fixture);
      // Only the top tier shows its heat sink from above.
      if (t === TOWER_TIERS - 1) {
        for (let f = -1; f <= 1; f++) k.box([0.008, 0.026, D - 0.34], [x + f * 0.025, ly + 0.045, 0], p.metal);
        k.box([0.09, 0.05, 0.24], [x, ly + 0.055, 0], p.metalDeep);
      }
    }
  }
  const cable = isDark() ? p.rubber : p.metalDeep;
  // Top frame: side rails, a cable tray along one side with the lamp feed, end caps.
  for (const x of [-X, X]) k.box([0.05, 0.05, D], [x, TOP, 0], p.metal);
  for (const z of [-Z, Z]) k.box([W - 0.1, 0.05, 0.05], [0, TOP, z], p.metal);
  k.box([0.012, 0.05, PITCH], [-X - 0.05, TOP + 0.06, 0], p.metalDeep).box([0.012, 0.05, PITCH], [-X + 0.09, TOP + 0.06, 0], p.metalDeep).box([0.14, 0.01, PITCH], [-X + 0.02, TOP + 0.04, 0], p.metalDeep);
  k.pipe([-X, TOP + 0.06, -PITCH / 2], [-X, TOP + 0.06, PITCH / 2], 0.02, cable, 5).pipe([-X + 0.045, TOP + 0.055, -PITCH / 2], [-X + 0.045, TOP + 0.055, PITCH / 2], 0.014, cable, 5);
  return k.build();
}

/** One tier's tray: a shallow white trough with a raised lip and a raft with planting holes. Origin at its underside. */
export function trayGeometry(p: TowerPalette, far: boolean): BufferGeometry {
  const k = new Kit();
  const w = W - 0.09, d = D - 0.05;
  if (far) return k.box([w, 0.1, d], [0, 0.05, 0], p.tray).build();
  const lip = 0.022, h = 0.11;
  for (const s of [-1, 1]) {
    k.box([lip, h, d], [s * (w / 2 - lip / 2), h / 2, 0], p.tray);
    k.box([w, h, lip], [0, h / 2, s * (d / 2 - lip / 2)], p.tray);
    // The rolled edge on the long sides.
    k.box([0.05, 0.014, d + 0.01], [s * (w / 2), h, 0], p.tray);
  }
  k.quad([-w / 2, BED, d / 2], [w, 0, 0], [0, 0, -d], p.raft);
  for (const x of BED_X) for (const z of BED_Z) k.quad([x - 0.035, BED + 0.002, z + 0.035], [0.07, 0, 0], [0, 0, -0.07], "#121417");
  return k.build();
}
/** Where the plants stand in a tray: three across, six along. */
export const BED_X = [-0.37, 0, 0.37];
export const BED_Z = Array.from({ length: 6 }, (_, i) => (i - 2.5) * 0.325);

/**
 * The lit part of a tier's three light bars: a frosted lens with the diodes
 * showing through as brighter beads. It is seen from the side, never from
 * above, so the lens hangs below the aluminium. White: lit or not is the
 * instance's colour.
 */
export function lampGeometry(far: boolean): BufferGeometry {
  const k = new Kit();
  const L = D - 0.28;
  if (far) {
    // From the site a lens is thinner than a pixel: a taller band on the four sides, and no top, so nothing glares from above.
    const y = LAMP - 0.04, h = 0.055, x = W / 2 + 0.005, z = D / 2 + 0.005;
    k.quad([x, y, z], [0, 0, -2 * z], [0, h, 0], "#ffffff").quad([-x, y, -z], [0, 0, 2 * z], [0, h, 0], "#ffffff");
    return k.quad([-x, y, z], [2 * x, 0, 0], [0, h, 0], "#ffffff").quad([x, y, -z], [-2 * x, 0, 0], [0, h, 0], "#ffffff").build();
  }
  const h = 0.056, y = LAMP + 0.007 - h;
  // White diodes with a deep red one every third (the horticultural mix), under a frosted cover.
  const strip = (o: [number, number], u: [number, number], n: number) => {
    for (let i = 0; i < n; i++) {
      const at = (t: number): [number, number, number] => [o[0] + (u[0] * (i + t)) / n, y, o[1] + (u[1] * (i + t)) / n];
      const long = (t: number): [number, number, number] => [(u[0] * t) / n, 0, (u[1] * t) / n];
      k.quad(at(0), long(0.45), [0, h, 0], i % 3 === 1 ? "#ffc0d3" : "#ffffff");
      k.quad(at(0.45), long(0.55), [0, h, 0], "#ecd9e4");
    }
  };
  const ex = LAMP_X[2] + 0.037, ez = Z + 0.026;
  strip([ex, L / 2], [0, -L], 8);
  strip([-ex, -L / 2], [0, L], 8);
  // A cross bar closes the frame at each end, facing out.
  strip([-X + 0.03, ez], [2 * X - 0.06, 0], 5);
  strip([X - 0.03, -ez], [0.06 - 2 * X, 0], 5);
  // The middle bar: one plain glow is enough, it only shows between the plants.
  for (const s of [-1, 1]) k.quad([s * 0.035, y, (s * L) / 2], [0, 0, -s * L], [0, h, 0], "#f6e8f0");
  return k.build();
}

/** Where the supply riser stands. */
const RX = X + 0.11, RZ = -Z + 0.1;
const DZ = Z - 0.12;
/** Supply riser with a branch into every tray, and its length of the floor main. White with baked shade: idle or pulsing is the instance's colour. */
export function riserGeometry(far: boolean): BufferGeometry {
  const k = new Kit();
  // Unlit, so the round shape is painted on: bright towards the aisle, dark behind.
  const tube = (from: [number, number, number], to: [number, number, number], r: number) => k.pipe(from, to, r, "#ffffff", far ? 4 : 7);
  tube([RX, 0.1, RZ], [RX, TOP - 0.1, RZ], far ? 0.055 : 0.036);
  if (!far) {
    for (let t = 0; t < TOWER_TIERS; t++) {
      const y = trayY(t) + 0.15;
      tube([RX, y, RZ], [X - 0.12, y, RZ], 0.014);
      tube([X - 0.12, y, RZ], [X - 0.12, y - 0.05, RZ], 0.014);
      k.pipe([RX, y - 0.035, RZ], [RX, y + 0.035, RZ], 0.047, "#c9c9c9", 8, true);
    }
    tube([RX, 0.1, RZ], [RX + 0.1, 0.1, RZ], 0.036);
    tube([RX + 0.1, 0.1, -PITCH / 2], [RX + 0.1, 0.1, PITCH / 2], 0.042);
  }
  for (let i = 0; i < k.col.length; i += 3) {
    const s = 0.62 + 0.38 * Math.max(0, k.nor[i] * 0.55 + k.nor[i + 1] * 0.5 - k.nor[i + 2] * 0.65);
    k.col[i] *= s;
    k.col[i + 1] *= s;
    k.col[i + 2] *= s;
  }
  return k.build();
}

/** Plastic parts: drain stack and return main, tier valves, the controller box, the beacon's post. */
export function fittingsGeometry(p: TowerPalette): BufferGeometry {
  const k = new Kit();
  k.pipe([RX, 0.1, DZ], [RX, trayY(TOWER_TIERS - 1) + 0.02, DZ], 0.03, p.pvc, 7);
  for (let t = 0; t < TOWER_TIERS; t++) {
    const y = trayY(t);
    k.pipe([X - 0.06, y + 0.01, DZ], [RX, y - 0.05, DZ], 0.018, p.pvc, 5);
    k.pipe([RX, y - 0.08, DZ], [RX, y - 0.02, DZ], 0.04, p.pvc, 6, true);
    // A dark valve body with its lever on every branch.
    k.box([0.055, 0.05, 0.05], [RX - 0.07, y + 0.15, RZ], p.rubber);
    k.box([0.05, 0.01, 0.016], [RX - 0.05, y + 0.185, RZ], C.steelLight);
  }
  k.pipe([RX, 0.1, DZ], [RX + 0.2, 0.09, DZ], 0.03, p.pvc, 6);
  k.pipe([RX + 0.2, 0.09, -PITCH / 2], [RX + 0.2, 0.09, PITCH / 2], 0.05, p.pvc, 8);
  k.pipe([RX + 0.2, 0.09, PITCH / 2 - 0.06], [RX + 0.2, 0.09, PITCH / 2], 0.062, p.metalDeep, 8);
  k.box([0.3, 0.05, 0.05], [RX + 0.13, 0.045, 0.2], p.metalDeep);
  // Controller at chest height on the service side, with a conduit up to the lamp feed.
  k.box([0.11, 0.36, 0.3], [X + 0.09, 1.42, 0.32], p.box, 0.018);
  k.box([0.05, 0.05, 0.36], [X + 0.035, 1.3, 0.32], p.metalDeep);
  k.pipe([X + 0.06, 1.6, 0.32], [X + 0.06, TOP, 0.32], 0.012, p.metalDeep, 5);
  for (const z of [0.24, 0.32, 0.4]) k.pipe([X + 0.09, 1.25, z], [X + 0.09, 1.17, z], 0.016, p.rubber, 5, true);
  // Number plate behind the lettering, and the beacon's bracket on the top frame.
  k.box([0.012, 0.15, 0.6], [X + 0.03, TOP + 0.015, -0.1], "#1c2025");
  k.pipe([0, TOP - 0.02, 0], [0, TOP + 0.1, 0], 0.022, p.metalDeep, 6);
  k.box([W - 0.1, 0.03, 0.05], [0, TOP - 0.01, 0], p.metalDeep);
  return k.build();
}

/** The status beacon: a lens on a short post, and a repeater strip on the controller. */
export function beaconGeometry(far: boolean): BufferGeometry {
  const k = new Kit();
  if (far) return k.pipe([0, TOP + 0.02, 0], [0, TOP + 0.34, 0], 0.2, "#ffffff", 10, true).build();
  k.pipe([0, TOP + 0.09, 0], [0, TOP + 0.21, 0], 0.125, "#ffffff", 16, true);
  k.pipe([0, TOP + 0.21, 0], [0, TOP + 0.25, 0], 0.125, "#ffffff", 16, true, 0.085);
  k.box([0.012, 0.02, 0.2], [X + 0.146, 1.565, 0.32], "#ffffff");
  // The sides a little deeper than the top, so it reads as a lamp and not a dot.
  for (let i = 0; i < k.col.length; i += 3) if (k.nor[i + 1] < 0.5) for (let c = 0; c < 3; c++) k.col[i + c] *= 0.72;
  return k.build();
}

/** Lettering and controller screens for every tower, in world space (they never move or change). */
export function signGeometry(towers: { id: string; x: number; z: number }[]): BufferGeometry {
  const k = new Kit();
  const ink = "#dfe5eb", trace = "#7fb7d8";
  towers.forEach((t, i) => {
    const x = t.x + X + 0.147;
    // Screen: a dark glass with a header, a trend and two readings.
    k.quad([x, 1.33, t.z + 0.43], [0, 0, -0.22], [0, 0.2, 0], "#0c2230");
    k.quad([x + 0.002, 1.495, t.z + 0.42], [0, 0, -0.09], [0, 0.018, 0], ink);
    for (let b = 0; b < 8; b++) k.quad([x + 0.002, 1.37, t.z + 0.415 - b * 0.0245], [0, 0, -0.016], [0, 0.03 + 0.06 * Math.abs(Math.sin(i * 1.7 + b * 0.9)), 0], trace);
    k.quad([x + 0.002, 1.345, t.z + 0.42], [0, 0, -0.12], [0, 0.01, 0], ink);
    k.text(t.id, [t.x + X + 0.038, TOP + 0.065, t.z + 0.12], [0, 0, -1], 0.021, ink);
  });
  // The row's letter on the end frame, facing the way in from the yard side and the spine side.
  for (const { row, x } of TOWER_ROWS) {
    const z0 = towerZ(0) - D / 2 - 0.05, z1 = towerZ(7) + D / 2 + 0.05;
    k.quad([x + 0.24, 3.98, z0], [-0.48, 0, 0], [0, 0.48, 0], "#15181c").text(row, [x + 0.105, 4.395, z0 - 0.004], [-1, 0, 0], 0.07, ink);
    k.quad([x - 0.24, 3.98, z1], [0.48, 0, 0], [0, 0.48, 0], "#15181c").text(row, [x - 0.105, 4.395, z1 + 0.004], [1, 0, 0], 0.07, ink);
  }
  return k.build();
}
