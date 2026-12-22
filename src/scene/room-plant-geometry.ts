import { type BufferGeometry, TorusGeometry } from "three";
import { C, isDark, liquidColor, shade } from "@/lib/theme";
import { TOWER_ROWS, TOWER_SIZE, towerZ } from "@/sim/layout";
import { Kit } from "./kit";

/**
 * Grow room plant as whole-room meshes, one per material: air handlers on their
 * steel stands with ducts and fabric socks, dosing skids and their floor mains,
 * the aisle drain, a scissor lift and a harvest cart. World metres.
 */

type V3 = [number, number, number];
export const HVAC: { id: string; at: V3 }[] = [
  { id: "HVAC-V1", at: [-36.2, 5.4, -27] },
  { id: "HVAC-V2", at: [-17.2, 5.4, -27] },
];
export const DOSING: { id: string; at: V3 }[] = [
  { id: "DOS-V1", at: [-23.2, 0, -27.6] },
  { id: "DOS-V2", at: [-4.2, 0, -27.6] },
];
/** Fan centres on an air handler, and the shroud's inner radius. */
export const FANS = [-0.78, 0.82];
export const FAN_R = 0.56;
const FAN_X = -0.12;
export const fanAt = (unit: number, k: number): V3 => [HVAC[unit].at[0] + FAN_X, HVAC[unit].at[1] + 1.36, HVAC[unit].at[2] + FANS[k]];

export interface RoomPlantGeometry {
  paint: BufferGeometry;
  metal: BufferGeometry;
  glow: BufferGeometry;
  shell: BufferGeometry;
}

export function roomPlantGeometry(): RoomPlantGeometry {
  const dark = isDark();
  const c: Paints = {
    body: shade("#eceff2", 0.36),
    bodyDeep: shade("#c3cad1", 0.5),
    trim: dark ? "#3b4149" : "#7d8894",
    black: "#1b1e22",
    metal: dark ? "#a3abb4" : "#c6cdd5",
    metalDeep: dark ? "#777f89" : "#8a94a0",
    sock: shade("#e9ecef", 0.4),
    pvc: shade("#cdd4db", 0.42),
    water: dark ? "#5b7c98" : "#a9cdea",
  };
  const paint = new Kit(), metal = new Kit(), glow = new Kit(), shell = new Kit();
  HVAC.forEach(({ at }) => airHandler(paint, metal, at, c));
  DOSING.forEach(({ at }) => dosingSkid(paint, metal, glow, shell, at, c));
  for (const room of [0, 1]) floorServices(paint, metal, room, c);
  scissorLift(paint, metal, [-29.9, 0, -17.6], c);
  harvestCart(paint, metal, [-10.4, 0, -18.4], c);
  return { paint: paint.build(), metal: metal.build(), glow: glow.build(), shell: shell.build() };
}

type Paints = Record<"body" | "bodyDeep" | "trim" | "black" | "metal" | "metalDeep" | "sock" | "pvc" | "water", string>;

function airHandler(p: Kit, m: Kit, [x, y, z]: V3, c: Paints) {
  const P = (dx: number, dy: number, dz: number): V3 => [x + dx, y + dy, z + dz];
  const W = 2.5, H = 1.16, D = 3.3;
  // Casing on a base rail, its lid proud of the panels.
  m.box([W + 0.06, 0.12, D + 0.06], P(0, 0.06, 0), c.metalDeep, 0.02);
  p.box([W, H, D], P(0, 0.12 + H / 2, 0), c.body, 0.05);
  p.box([W + 0.05, 0.05, D + 0.05], P(0, H + 0.12, 0), c.bodyDeep, 0.02);
  // Service doors on both long sides: a shadow gap, two hinges and a lever handle each.
  for (const s of [1, -1])
    for (const [dz, len] of [[-1.08, 0.86], [-0.02, 1.02], [1.1, 0.86]]) {
      const fx = s * (W / 2 + 0.006);
      p.box([0.012, H - 0.16, len], P(fx - s * 0.003, 0.12 + H / 2, dz), c.trim);
      p.box([0.03, H - 0.2, len - 0.04], P(fx, 0.12 + H / 2, dz), c.body, 0.01);
      m.box([0.03, 0.2, 0.035], P(fx + s * 0.03, 0.12 + H / 2, dz - len / 2 + 0.1), c.metalDeep, 0.008);
      for (const hy of [0.4, 1.0]) m.box([0.03, 0.09, 0.04], P(fx + s * 0.02, hy, dz + len / 2 - 0.03), c.metalDeep);
    }
  // Louvred intake on the near end, with a hood; a filter gauge beside it.
  const front = -D / 2;
  p.box([1.72, 0.9, 0.05], P(-0.24, 0.72, front - 0.01), c.trim);
  p.box([1.62, 0.8, 0.02], P(-0.24, 0.72, front - 0.035), c.black);
  for (let i = 0; i < 9; i++) m.box([1.62, 0.014, 0.1], P(-0.24, 0.37 + i * 0.088, front - 0.065), c.metal, 0, [0.62, 0, 0]);
  p.box([1.8, 0.03, 0.2], P(-0.24, 1.2, front - 0.09), c.bodyDeep, 0, [-0.25, 0, 0]);
  p.box([0.4, 0.62, 0.05], P(0.92, 0.76, front - 0.02), c.bodyDeep, 0.012);
  m.pipe(P(0.92, 0.9, front - 0.04), P(0.92, 0.9, front - 0.065), 0.075, c.metal, 12, true);
  p.pipe(P(0.92, 0.9, front - 0.066), P(0.92, 0.9, front - 0.069), 0.058, "#f1f3f4", 12, true);
  // Fan shrouds with their finger guards.
  for (const dz of FANS) {
    p.pipe(P(FAN_X, H + 0.13, dz), P(FAN_X, H + 0.32, dz), FAN_R + 0.1, c.bodyDeep, 24, false, FAN_R + 0.04);
    p.pipe(P(FAN_X, H + 0.32, dz), P(FAN_X, H + 0.13, dz), FAN_R + 0.02, c.trim, 24);
    m.add(new TorusGeometry(FAN_R + 0.03, 0.022, 5, 24), P(FAN_X, H + 0.33, dz), c.metal, [Math.PI / 2, 0, 0]);
    p.pipe(P(FAN_X, H + 0.146, dz), P(FAN_X, H + 0.15, dz), FAN_R + 0.04, c.black, 24, true);
    for (const r of [0.14, 0.27, 0.4]) m.add(new TorusGeometry(r, 0.007, 3, 20), P(FAN_X, H + 0.335, dz), c.metal, [Math.PI / 2, 0, 0]);
    for (let k = 0; k < 4; k++) m.box([(FAN_R + 0.02) * 2, 0.012, 0.014], P(FAN_X, H + 0.345, dz), c.metal, 0, [0, (k * Math.PI) / 4, 0]);
    m.pipe(P(FAN_X, H + 0.2, dz), P(FAN_X, H + 0.35, dz), 0.09, c.metalDeep, 10, true);
  }
  // Electrical box, conduit and a lifting eye at each corner of the lid.
  p.box([0.34, 0.24, 0.5], P(0.98, H + 0.26, 0.1), c.body, 0.02);
  for (const ex of [-1.12, 1.12]) for (const ez of [-1.5, 1.5]) m.box([0.03, 0.09, 0.09], P(ex, H + 0.18, ez), c.metalDeep, 0.01);

  // Stand: four posts on base plates, ring beam, knee braces and rod bracing.
  const lx = W / 2 - 0.12, lz = D / 2 - 0.14;
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      m.box([0.13, y - 0.12, 0.13], [x + sx * lx, (y - 0.12) / 2, z + sz * lz], c.metalDeep, 0.015);
      m.box([0.32, 0.03, 0.32], [x + sx * lx, 0.06, z + sz * lz], c.metal);
      m.box([0.07, 0.07, 0.85], [x + sx * lx, y - 0.45, z + sz * (lz - 0.3)], c.metalDeep, 0, [sz * 0.785, 0, 0]);
    }
  for (const sx of [-1, 1]) m.box([0.12, 0.16, D], [x + sx * lx, y - 0.1, z], c.metalDeep, 0.015);
  for (const sz of [-1, 0, 1]) m.box([W, 0.12, 0.1], [x, y - 0.1, z + sz * lz], c.metalDeep, 0.012);
  for (const sx of [-1, 1]) {
    m.box([0.07, 0.07, D - 0.3], [x + sx * lx, 2.6, z], c.metalDeep);
    for (const [y0, y1] of [[0.25, 2.55], [2.65, 4.8]]) {
      m.pipe([x + sx * lx, y0, z - lz], [x + sx * lx, y1, z + lz], 0.016, c.metal, 4);
      m.pipe([x + sx * lx, y0, z + lz], [x + sx * lx, y1, z - lz], 0.016, c.metal, 4);
    }
  }

  // Return air: a galvanised drop with flanged joints, a flexible collar under the unit and a grille near the floor.
  const rx = x + 0.55, rz = z + 0.75;
  p.box([0.72, 0.22, 0.72], [rx, y - 0.13, rz], c.black, 0.02);
  m.box([0.66, y - 0.75, 0.66], [rx, 0.45 + (y - 0.75) / 2, rz], c.metal, 0.012);
  for (const fy of [0.46, 1.6, 2.75, 3.9, y - 0.27]) m.box([0.76, 0.045, 0.76], [rx, fy, rz], c.metalDeep, 0.008);
  p.box([0.5, 0.72, 0.02], [rx, 0.95, rz - 0.335], c.black);
  for (let i = 0; i < 7; i++) m.box([0.5, 0.012, 0.06], [rx, 0.66 + i * 0.097, rz - 0.35], c.metalDeep, 0, [0.6, 0, 0]);
  m.box([0.5, 0.42, 0.5], [rx, 0.24, rz], c.metalDeep, 0.02);

  // Supply air: out of the far end, a flexible collar, an elbow down, then a fabric sock along the outer wall (it hides no crop there).
  const sx = x - 0.72, sy = y - 0.62, z0 = z + D / 2;
  m.box([0.86, 0.72, 0.28], [sx, y + 0.62, z0 + 0.13], c.metal, 0.012);
  m.box([0.96, 0.82, 0.04], [sx, y + 0.62, z0 + 0.28], c.metalDeep);
  p.box([0.84, 0.7, 0.2], [sx, y + 0.62, z0 + 0.39], c.black, 0.02);
  m.box([0.86, 1.86, 0.8], [sx, y + 0.05, z0 + 0.88], c.metal, 0.03);
  for (const fy of [y + 0.2, y - 0.2]) m.box([0.94, 0.04, 0.88], [sx, fy, z0 + 0.88], c.metalDeep);
  m.pipe([sx, sy, z0 + 1.26], [sx, sy, z0 + 1.5], 0.31, c.metal, 18);
  const s0 = z0 + 1.5, s1 = -8.6, n = 8;
  for (let i = 0; i < n; i++) {
    const a = s0 + ((s1 - s0) * i) / n, b = s0 + ((s1 - s0) * (i + 1)) / n;
    p.pipe([sx, sy, a + 0.03], [sx, sy, b - 0.03], 0.28, c.sock, 18);
    // Seam ring and its hanger up to the suspension wire.
    p.pipe([sx, sy, b - 0.035], [sx, sy, b + 0.035], 0.29, c.bodyDeep, 18);
    m.pipe([sx, sy + 0.28, b], [sx, 5.3, b], 0.008, c.metal, 3);
    // Slots where the air comes out, facing the crop.
    for (let k = 0; k < 5; k++) p.box([0.012, 0.03, 0.14], [sx + 0.278, sy - 0.05, a + 0.22 + k * 0.3], c.trim);
  }
  p.pipe([sx, sy, s1], [sx, sy, s1 + 0.12], 0.28, c.sock, 18, true, 0.2);
  m.pipe([sx, 5.3, s0], [sx, 5.3, s1], 0.01, c.metal, 3);

  // Refrigerant pair, lagged, and the condensate line down a post.
  m.run([P(-0.9, 0.3, front), P(-0.9, 0.3, front - 0.3), [x - 0.9, 0.35, z + front - 0.3], [x - 0.9, 0.35, -29.8]], 0.045, c.metalDeep, 7);
  p.run([P(-0.72, 0.3, front), P(-0.72, 0.3, front - 0.3), [x - 0.72, 0.25, z + front - 0.3], [x - 0.72, 0.25, -29.8]], 0.06, c.black, 7);
  p.run([P(1.16, 0.2, front), P(1.16, 0.2, front - 0.08), [x + 1.16, 0.12, z + front - 0.08]], 0.025, c.pvc, 6);
}

function dosingSkid(p: Kit, m: Kit, g: Kit, s: Kit, [x, , z]: V3, c: Paints) {
  const P = (dx: number, dy: number, dz: number): V3 => [x + dx, dy, z + dz];
  // Skid: channel frame with fork pockets, drip tray, grating.
  m.box([2.4, 0.12, 0.1], P(0, 0.15, -0.62), c.metalDeep, 0.015).box([2.4, 0.12, 0.1], P(0, 0.15, 0.62), c.metalDeep, 0.015);
  for (const dx of [-1.15, -0.4, 0.4, 1.15]) m.box([0.1, 0.12, 1.2], P(dx, 0.15, 0), c.metalDeep);
  for (const dx of [-1.05, 1.05]) for (const dz of [-0.55, 0.55]) p.pipe(P(dx, 0.05, dz), P(dx, 0.1, dz), 0.07, c.black, 8, true);
  p.box([2.36, 0.03, 1.2], P(0, 0.225, 0), c.trim);
  // Back frame carrying the manifold.
  for (const dx of [-1.12, 0.42, 1.12]) m.box([0.07, 1.75, 0.07], P(dx, 1.08, 0.5), c.metal, 0.012);
  for (const y of [1.93, 1.28]) m.box([2.3, 0.07, 0.06], P(0, y, 0.5), c.metal, 0.012);
  p.box([1.5, 0.6, 0.02], P(-0.35, 1.6, 0.47), c.body);

  // Four dosing tanks: stock A, stock B, acid, and flush water. Graduated, with a lid, stirrer and a draw line to its pump.
  const liquids = [liquidColor.stockA, liquidColor.stockB, liquidColor.acid, liquidColor.water];
  const levels = [0.62, 0.74, 0.5, 0.82];
  m.box([1.66, 0.05, 0.5], P(-0.34, 0.8, -0.28), c.metal, 0.01);
  for (const dx of [-1.12, 0.44]) for (const dz of [-0.48, -0.08]) m.box([0.05, 0.56, 0.05], P(dx, 0.52, dz), c.metal);
  liquids.forEach((col, i) => {
    const dx = -0.94 + i * 0.4, dz = -0.28, y0 = 0.83, h = 0.84;
    p.pipe(P(dx, y0, dz), P(dx, y0 + h * levels[i], dz), 0.15, col, 18, true);
    s.pipe(P(dx, y0, dz), P(dx, y0 + h, dz), 0.17, "#dbe7ee", 18);
    p.pipe(P(dx, y0 + h, dz), P(dx, y0 + h + 0.05, dz), 0.18, c.black, 18, true);
    m.pipe(P(dx, y0 + h + 0.05, dz), P(dx, y0 + h + 0.2, dz), 0.045, c.metal, 10, true);
    p.pipe(P(dx, y0, dz), P(dx, y0 + 0.02, dz), 0.18, c.trim, 18, true);
    for (let k = 1; k < 6; k++) p.box([k % 2 ? 0.05 : 0.08, 0.007, 0.004], P(dx + 0.05, y0 + (h * k) / 6, dz - 0.168), c.black);
    // Dosing pump: motor, head and tubing.
    p.box([0.15, 0.16, 0.22], P(dx, 0.36, -0.3), c.trim, 0.02);
    p.pipe(P(dx, 0.36, -0.41), P(dx, 0.36, -0.48), 0.065, col, 12, true);
    m.pipe(P(dx, 0.36, -0.19), P(dx, 0.36, 0), 0.06, c.metal, 10, true);
    p.pipe(P(dx + 0.05, 0.8, dz), P(dx + 0.05, 0.42, -0.4), 0.012, c.black, 5);
    p.run([P(dx, 0.4, 0), P(dx, 0.4, 0.34), P(dx, 1.62, 0.4)], 0.016, c.pvc, 6);
    m.box([0.06, 0.09, 0.06], P(dx, 1.5, 0.4), c.metalDeep, 0.012);
  });
  // Manifold, mixing pump and the suction and pressure lines.
  p.pipe(P(-1.1, 1.64, 0.4), P(0.62, 1.64, 0.4), 0.05, c.water, 10, true);
  p.run([P(0.62, 1.64, 0.4), P(0.62, 0.5, 0.4), P(0.72, 0.5, 0.1)], 0.05, c.water, 10);
  m.pipe(P(0.62, 0.45, -0.16), P(0.98, 0.45, -0.16), 0.13, c.metalDeep, 14, true);
  for (let i = 0; i < 5; i++) m.pipe(P(0.68 + i * 0.055, 0.45, -0.16), P(0.69 + i * 0.055, 0.45, -0.16), 0.145, c.metal, 14, true);
  m.pipe(P(0.52, 0.45, -0.16), P(0.62, 0.45, -0.16), 0.16, c.metal, 14, true);
  m.box([0.5, 0.05, 0.26], P(0.76, 0.27, -0.16), c.metalDeep);
  m.pipe(P(0.18, 1.74, 0.4), P(0.18, 1.74, 0.34), 0.07, c.metal, 12, true);
  p.pipe(P(0.18, 1.74, 0.338), P(0.18, 1.74, 0.334), 0.056, "#f1f3f4", 12, true);

  // Controller cabinet, screen to the walkway.
  p.box([0.62, 0.92, 0.26], P(0.82, 1.42, 0.3), c.body, 0.025);
  p.box([0.5, 0.36, 0.02], P(0.82, 1.6, 0.165), c.black, 0.006);
  const f = z + 0.152;
  g.quad([x + 1.045, 1.445, f], [-0.45, 0, 0], [0, 0.31, 0], "#0d2634");
  g.quad([x + 1.03, 1.71, f - 0.002], [-0.2, 0, 0], [0, 0.022, 0], "#dfe8ee");
  for (let i = 0; i < 4; i++) {
    g.quad([x + 1.03, 1.655 - i * 0.05, f - 0.002], [-0.2, 0, 0], [0, 0.024, 0], "#17384a");
    g.quad([x + 1.03, 1.655 - i * 0.05, f - 0.003], [-0.2 * levels[i], 0, 0], [0, 0.024, 0], liquids[i]);
  }
  for (let i = 0; i < 9; i++) g.quad([x + 0.8 - i * 0.022, 1.505, f - 0.003], [-0.014, 0, 0], [0, 0.04 + 0.1 * Math.abs(Math.sin(i * 0.8 + 0.4)), 0], "#7fb7d8");
  for (let i = 0; i < 3; i++) m.pipe(P(0.98 - i * 0.12, 1.32, 0.17), P(0.98 - i * 0.12, 1.32, 0.145), 0.022, c.metal, 8, true);
  m.box([0.05, 0.14, 0.03], P(0.58, 1.12, 0.16), c.metalDeep, 0.01);
}

/** From the dosing skid along the back wall to both rows' floor mains, and the drain channel down the aisle. */
function floorServices(p: Kit, m: Kit, room: number, c: Paints) {
  const rows = TOWER_ROWS.filter((r) => r.room === (room ? "V2" : "V1"));
  const skid = DOSING[room].at;
  const first = towerZ(0) - (towerZ(1) - towerZ(0)) / 2, last = towerZ(7) + (towerZ(1) - towerZ(0)) / 2;
  const sx = TOWER_SIZE[0] / 2 - 0.03 + 0.11 + 0.1, rx = sx + 0.1;
  const zs = -28.55, zr = -28.75;
  for (const { x } of rows) {
    p.run([[x + sx, 0.1, first], [x + sx, 0.1, zs], [skid[0] - (x > skid[0] ? -0.6 : 0.6), 0.1, zs], [skid[0] - (x > skid[0] ? -0.6 : 0.6), 0.1, skid[2] - 0.4]], 0.042, c.water, 8);
    p.run([[x + rx, 0.09, first], [x + rx, 0.09, zr], [skid[0] + 1, 0.09, zr]], 0.05, c.pvc, 8);
    // Isolation valve on each row's main, flushing cap at its end.
    m.box([0.12, 0.12, 0.16], [x + sx, 0.1, first - 0.5], c.metalDeep, 0.02);
    m.box([0.03, 0.02, 0.2], [x + sx, 0.2, first - 0.5], c.metal);
    m.pipe([x + sx, 0.1, last], [x + sx, 0.1, last + 0.1], 0.055, c.metalDeep, 8, true);
    m.pipe([x + rx, 0.09, last], [x + rx, 0.09, last + 0.1], 0.062, c.metalDeep, 8, true);
  }
  // Drain: a stainless channel with a slotted grate, flush with the floor.
  const cx = (rows[0].x + rows[1].x) / 2 + 0.2, d0 = -26.6, d1 = -9.6;
  p.box([0.2, 0.012, d1 - d0], [cx, 0.052, (d0 + d1) / 2], c.black);
  for (const s of [-1, 1]) m.box([0.025, 0.016, d1 - d0], [cx + s * 0.11, 0.055, (d0 + d1) / 2], c.metal);
  for (let z = d0 + 0.1; z < d1; z += 0.2) m.box([0.2, 0.014, 0.05], [cx, 0.057, z], c.metalDeep);
}

/** The lift growers ride to the top tiers, parked with its deck part way up. */
function scissorLift(p: Kit, m: Kit, [x, , z]: V3, c: Paints) {
  const w = 0.8, d = 1.8;
  p.box([w, 0.3, d], [x, 0.32, z], c.bodyDeep, 0.035);
  p.box([w + 0.02, 0.05, d - 0.2], [x, 0.4, z], c.trim);
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const at: V3 = [x + sx * (w / 2 - 0.02), 0.18, z + sz * (d / 2 - 0.26)];
      p.pipe([at[0] - 0.05, at[1], at[2]], [at[0] + 0.05, at[1], at[2]], 0.14, c.black, 14, true);
      m.pipe([at[0] - 0.056, at[1], at[2]], [at[0] + 0.056, at[1], at[2]], 0.06, c.metal, 10, true);
    }
  // Three scissor stages; pins where the arms cross and meet.
  const y0 = 0.5, n = 3, h = 0.42, half = d / 2 - 0.2;
  for (const sx of [-0.3, 0.3])
    for (let i = 0; i < n; i++) {
      const a = y0 + i * h, b = a + h;
      m.pipe([x + sx, a, z - half], [x + sx, b, z + half], 0.03, c.metal, 4);
      m.pipe([x + sx * 0.86, a, z + half], [x + sx * 0.86, b, z - half], 0.03, c.metalDeep, 4);
    }
  for (let i = 0; i <= n; i++) for (const s of [-1, 1]) m.pipe([x - 0.33, y0 + i * h, z + s * half], [x + 0.33, y0 + i * h, z + s * half], 0.026, c.metalDeep, 6, true);
  m.pipe([x, 0.55, z - 0.35], [x, 1.2, z + 0.1], 0.045, c.metal, 8, true);
  // Deck, toe boards and guard rails, a control box on the rail.
  const dy = y0 + n * h + 0.05;
  p.box([w, 0.08, d], [x, dy, z], c.body, 0.015);
  for (const s of [-1, 1]) {
    p.box([0.015, 0.12, d], [x + s * (w / 2 - 0.01), dy + 0.09, z], c.bodyDeep);
    p.box([w, 0.12, 0.015], [x, dy + 0.09, z + s * (d / 2 - 0.01)], c.bodyDeep);
    for (const hy of [0.55, 1.0]) {
      m.pipe([x + s * (w / 2 - 0.03), dy + hy, z - d / 2 + 0.03], [x + s * (w / 2 - 0.03), dy + hy, z + d / 2 - 0.03], 0.019, c.metal, 6);
      m.pipe([x - w / 2 + 0.03, dy + hy, z + s * (d / 2 - 0.03)], [x + w / 2 - 0.03, dy + hy, z + s * (d / 2 - 0.03)], 0.019, c.metal, 6);
    }
    for (const pz of [-d / 2 + 0.03, 0, d / 2 - 0.03]) m.pipe([x + s * (w / 2 - 0.03), dy, z + pz], [x + s * (w / 2 - 0.03), dy + 1.0, z + pz], 0.019, c.metal, 6);
  }
  p.box([0.2, 0.22, 0.1], [x + 0.2, dy + 0.94, z - d / 2 + 0.02], c.trim, 0.015);
}

/** A stainless picking cart with nested harvest crates. */
function harvestCart(p: Kit, m: Kit, [x, , z]: V3, c: Paints) {
  const w = 0.7, d = 1.3;
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const px = x + sx * (w / 2 - 0.03), pz = z + sz * (d / 2 - 0.03);
      m.pipe([px, 0.17, pz], [px, 1.28, pz], 0.02, c.metal, 6);
      p.pipe([px - 0.022, 0.1, pz], [px + 0.022, 0.1, pz], 0.075, c.black, 12, true);
      m.box([0.06, 0.05, 0.07], [px, 0.18, pz], c.metalDeep);
    }
  for (const y of [0.24, 0.72, 1.2]) {
    m.box([w, 0.025, d], [x, y, z], c.metal, 0.006);
    for (const s of [-1, 1]) m.box([0.012, 0.06, d], [x + s * (w / 2), y + 0.03, z], c.metal);
  }
  m.run([[x - 0.3, 1.2, z - d / 2], [x - 0.3, 1.36, z - d / 2 - 0.16], [x + 0.3, 1.36, z - d / 2 - 0.16], [x + 0.3, 1.2, z - d / 2]], 0.016, c.metal, 6);
  for (const y of [0.255, 0.735])
    for (const dz of [-0.31, 0.31])
      for (let i = 0; i < 2; i++) {
        const yy = y + 0.09 + i * 0.18;
        p.box([0.54, 0.16, 0.54], [x, yy, z + dz], i ? c.body : c.bodyDeep, 0.02);
        p.box([0.58, 0.025, 0.58], [x, yy + 0.075, z + dz], c.body, 0.008);
      }
  p.box([0.5, 0.015, 0.34], [x, 1.22, z + 0.25], C.steelLight, 0.004);
}

/** One fan rotor: five pitched, tapered blades on a hub. Origin at the hub, turning about y. */
export function rotorGeometry(): BufferGeometry {
  const k = new Kit();
  const blade = isDark() ? "#8b949e" : "#6d7884";
  k.pipe([0, -0.04, 0], [0, 0.05, 0], 0.12, "#30363d", 12, true);
  const BLADES = 5;
  for (let i = 0; i < BLADES; i++) {
    const a = (i / BLADES) * Math.PI * 2;
    const at = (r: number, off: number, y: number): V3 => [Math.cos(a) * r - Math.sin(a) * off, y, Math.sin(a) * r + Math.cos(a) * off];
    const p0 = at(0.1, -0.05, 0.05), p1 = at(0.54, -0.17, 0.05), p3 = at(0.1, 0.07, -0.03);
    const u: V3 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], v: V3 = [p3[0] - p0[0], p3[1] - p0[1], p3[2] - p0[2]];
    k.quad(p0, v, u, blade);
    k.quad([p0[0] + v[0], p0[1] + v[1], p0[2] + v[2]], [v[0] * 0.9, v[1] * 0.5, v[2] * 0.9], [u[0] * 0.96, u[1], u[2] * 0.96], blade);
  }
  return k.build();
}
