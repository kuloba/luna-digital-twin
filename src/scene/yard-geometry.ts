import { type BufferGeometry, MathUtils } from "three";
import { C, isDark, liquidColor, shade, shadeLight } from "@/lib/theme";
import { TANKS } from "@/sim/layout";
import { box, drum, hoop, Kit, lettering, type P3, pipe, plate, turned } from "./yard-kit";

/**
 * The utilities yard as merged geometry: tank shells, pipework, rack and bunds.
 *
 * One rule shows the level on every tank: a clear barrel (or a set of tall
 * sight slots all the way round, where the real vessel would be insulated)
 * with a hoop at each quarter, so the liquid line reads against the same
 * 0 / 25 / 50 / 75 / 100 marks from any side.
 */
export type Tank = (typeof TANKS)[number];
export type TankRole = Tank["role"];

/** The finished floor of the yard. */
const F = 0.05;
/** The standard camera's side: slots, plates and gauges are set out from here. */
const CAM = MathUtils.degToRad(158);
const deg = MathUtils.degToRad;

/** Where the liquid sits: 0 % at y0, 100 % at y1, inside a barrel of radius r. */
export interface Gauge {
  x: number;
  z: number;
  r: number;
  y0: number;
  y1: number;
  role: TankRole;
  /** Index of the tank it follows. */
  tank: number;
}

const WALL = 0.06;

function span({ role, h }: Tank): [number, number] {
  if (role === "water") return [0.12, h - 0.12];
  if (role === "mix" || role === "drain") return [0.5, h - 0.44];
  if (role === "co2") return [1.2, h - 0.85];
  if (role === "heat") return [0.7, h - 0.95];
  return [0.34, h - 0.52];
}

/** External sight tubes on the stock and acid tanks. */
const tubeAt = (t: Tank): P3 => {
  const a = CAM + deg(48);
  return [t.x + Math.sin(a) * (t.r + 0.15), 0, t.z + Math.cos(a) * (t.r + 0.15)];
};
const hasTube = (t: Tank) => t.role === "stockA" || t.role === "stockB" || t.role === "acid";

export const GAUGES: Gauge[] = [
  ...TANKS.map((t, tank) => {
    const [y0, y1] = span(t);
    return { x: t.x, z: t.z, r: t.r - WALL * 2, y0, y1, role: t.role, tank };
  }),
  ...TANKS.flatMap((t, tank) => {
    if (!hasTube(t)) return [];
    const [y0, y1] = span(t);
    const [x, , z] = tubeAt(t);
    return [{ x, z, r: 0.036, y0, y1, role: t.role, tank }];
  }),
];

/** Status lamp per tank: on the lid, or on a post where the middle is taken (agitator) or open (basin). */
export function lampAt({ role, r, h }: Tank): P3 {
  if (role === "water") return [Math.sin(CAM) * r, h + 0.2, Math.cos(CAM) * r];
  if (role === "mix" || role === "drain") return [Math.sin(CAM) * r * 0.62, h + 0.12, Math.cos(CAM) * r * 0.62];
  return [0, h + 0.12, 0];
}

function palette() {
  const dark = isDark();
  return {
    pe: shadeLight("#eef0f1", 0.22, "#3c4046"),
    white: shadeLight("#f4f5f6", 0.16, "#3c4046"),
    clad: shadeLight("#e6e8ea", 0.26, "#3c4046"),
    inox: dark ? "#c6cacf" : "#d6dade",
    zinc: dark ? "#b3b8be" : "#cdd1d5",
    frame: dark ? "#80858b" : "#969ba1",
    concrete: shade("#d2d4d6", 0.55),
    pit: shade("#b4b8bc", 0.74),
    dark: dark ? "#3a3e44" : "#43484e",
    ink: "#26292d",
    // Lighter than the yard in the dark, so an empty tank still reads as a vessel and not as a hole.
    liner: dark ? "#4a5057" : "#dfe3e7",
    night: dark ? "#22262b" : "#4c5259",
    frost: dark ? "#d3dbe1" : "#eef6fa",
  };
}

const polar = (a: number, r: number, y: number): P3 => [Math.sin(a) * r, y, Math.cos(a) * r];

export function buildYard(): Record<string, BufferGeometry> {
  const k = new Kit();
  const p = palette();

  /** Flange pair on a pipe at a point, along an axis. */
  const flange = (at: P3, axis: "x" | "y" | "z", r: number, bucket = "metal", color = p.inox) => {
    for (const s of [-0.03, 0.03]) {
      const a: P3 = [...at], b: P3 = [...at], i = "xyz".indexOf(axis);
      a[i] += s - 0.02;
      b[i] += s + 0.02;
      k.add(bucket, color, pipe([a, b], r * 1.75, 12));
    }
  };
  /** Coloured identification sleeve. */
  const band = (a: P3, b: P3, r: number, color: string) => k.add("plastic", color, pipe([a, b], r + 0.012, 12));
  /** Gate valve: body, stem and hand wheel standing up from the pipe. */
  const valve = ([x, y, z]: P3, r: number) => {
    k.add("paint", p.dark, drum(r * 1.5, r * 3.4, 10), [x, y - r * 1.7, z]);
    k.add("galvanised", p.zinc, drum(0.018, 0.26, 6), [x, y + r * 1.7, z]);
    const wheel = r * 1.5 + 0.05;
    k.add("paint", p.dark, turned([[wheel - 0.03, 0], [wheel, 0.015], [wheel - 0.03, 0.03], [wheel - 0.05, 0.015], [wheel - 0.03, 0]], 14), [x, y + r * 1.7 + 0.2, z]);
    k.add("paint", p.dark, box(wheel * 1.8, 0.02, 0.025, 0.004), [x, y + r * 1.7 + 0.205, z]);
    k.add("paint", p.dark, box(0.025, 0.02, wheel * 1.8, 0.004), [x, y + r * 1.7 + 0.205, z]);
  };
  /** Name plate on a stand-off, facing outward at angle a. */
  const sign = (text: string, a: number, r: number, y: number, size = 0.2) => {
    const w = text.length * size * 0.98 + 0.14;
    k.add("paint", p.white, box(w, size * 1.8, 0.03, 0.01), polar(a, r, y - size * 0.9), a);
    k.add("paint", p.ink, lettering(text, size), polar(a, r + 0.022, y), a);
  };
  const post = (at: P3, h: number) => k.add("galvanised", p.zinc, drum(0.035, h, 8), at);

  /** The clear barrel: glass in front, a plain liner seen through it above the liquid. */
  const barrel = (t: Tank, y0: number, y1: number, liner: string, slots?: { n: number; w: number }) => {
    const r = t.r - WALL * 0.6;
    k.add("liner", liner, turned([[r - 0.02, y0 - 0.06], [r - 0.02, y1 + 0.06]], 56));
    if (!slots) k.add("glass", "#ffffff", turned([[r, y0], [r, y1]], 56));
    else for (let i = 0; i < slots.n; i++) k.add("glass", "#ffffff", turned([[r, y0], [r, y1]], 8, CAM + (i / slots.n) * Math.PI * 2 - slots.w / 2, slots.w));
  };
  /** Hoops at 25, 50 and 75 %. */
  const quarters = (r: number, y0: number, y1: number, bucket: string, color: string, h = 0.06, out = 0.035) => {
    for (const f of [0.25, 0.5, 0.75]) k.add(bucket, color, hoop(r - 0.03, y0 + (y1 - y0) * f, h, out + 0.03, 56));
  };
  /** Shell between the slots, with a frame round each opening. */
  const slotted = (r: number, y0: number, y1: number, n: number, w: number, bucket: string, color: string, frame: string) => {
    const pitch = (Math.PI * 2) / n;
    for (let i = 0; i < n; i++) {
      const c = CAM + i * pitch;
      k.add(bucket, color, turned([[r, y0], [r, y1]], Math.max(6, Math.round((pitch - w) / deg(6))), c + w / 2, pitch - w));
      for (const s of [-1, 1]) k.add("metal", frame, box(0.05, y1 - y0, WALL * 2 + 0.05, 0.012), polar(c + (s * w) / 2, r - 0.03, y0), c + (s * w) / 2);
      for (const y of [y0, y1]) k.add("metal", frame, turned([[r - WALL, y - 0.03], [r + 0.025, y - 0.03], [r + 0.025, y + 0.03], [r - WALL, y + 0.03]], 8, c - w / 2, w));
    }
  };

  TANKS.forEach((t) => {
    const { r, h, role } = t;
    const [y0, y1] = span(t);
    const tint = liquidColor[role];
    k.at(t.x, 0, t.z);

    if (hasTube(t)) {
      // Moulded polyethylene: foot, clear barrel with moulded staves, domed shoulder, screw manway.
      k.add("plastic", p.pe, turned([[r + 0.05, F], [r + 0.05, F + 0.08], [r + 0.01, F + 0.14], [r + 0.01, y0]], 48));
      barrel(t, y0, y1, p.liner);
      quarters(r, y0, y1, "plastic", p.pe, 0.055);
      for (let i = 0; i < 6; i++) k.add("plastic", p.pe, box(0.09, y1 - y0, 0.06, 0.02), polar(CAM + deg(30 + i * 60), r - 0.005, y0), CAM + deg(30 + i * 60));
      k.add("plastic", p.pe, turned([[r - 0.05, y1 - 0.02], [r + 0.04, y1], [r + 0.04, y1 + 0.1], [r, y1 + 0.15], [r * 0.93, y1 + 0.24], [r * 0.78, h - 0.17], [r * 0.55, h - 0.1], [0, h - 0.07]], 48));
      k.add("plastic", tint, hoop(r + 0.035, y1 + 0.05, 0.075, 0.012));
      k.add("plastic", p.dark, turned([[r * 0.36, h - 0.12], [r * 0.36, h - 0.02], [r * 0.33, h + 0.02], [r * 0.2, h + 0.05], [0, h + 0.06]], 20));
      for (let i = 0; i < 10; i++) k.add("plastic", p.dark, box(0.03, 0.07, 0.03, 0.008), polar((i / 10) * Math.PI * 2, r * 0.365, h - 0.1), (i / 10) * Math.PI * 2);
      // Vent and fill stub beside the manway.
      const v = CAM + deg(110);
      const [vx, , vz] = polar(v, r * 0.62, 0);
      k.add("plastic", p.pe, pipe([[vx, h - 0.25, vz], [vx, h + 0.16, vz], [vx * 1.35, h + 0.16, vz * 1.35], [vx * 1.35, h + 0.02, vz * 1.35]], 0.045, 8, 0.09));
      if (role === "acid") {
        // Hazard diamond, in neutrals: yellow and red belong to alerts.
        for (const a of [CAM - deg(8), CAM + Math.PI]) {
          const diamond = (s: number, out: number, c: string) => {
            const g = box(s, s, 0.02, 0.006).translate(0, -s / 2, 0).rotateZ(Math.PI / 4);
            k.add("paint", c, g, polar(a, r + 0.05 + out, y1 + 0.12), a);
          };
          diamond(0.34, 0, p.ink);
          diamond(0.28, 0.012, p.white);
          k.add("paint", p.ink, lettering("HNO3", 0.075, 1.1), polar(a, r + 0.076, y1 + 0.12), a);
        }
      } else for (const a of [CAM - deg(8), CAM + Math.PI]) sign(role === "stockA" ? "A" : "B", a, r + 0.08, y1 + 0.13, 0.24);
      // Sight tube: isolating cocks, a scale behind it and a mark every 10 %.
      const a = CAM + deg(48), tr = r + 0.15;
      for (const y of [y0 - 0.05, y1 + 0.05]) {
        k.add("metal", p.inox, pipe([polar(a, r - 0.05, y), polar(a, tr + 0.02, y)], 0.035, 8));
        k.add("metal", p.inox, drum(0.06, 0.1, 8), polar(a, tr, y - 0.05));
      }
      k.add("glass", "#ffffff", turned([[0.055, y0], [0.055, y1]], 12), polar(a, tr, 0));
      k.add("paint", p.white, box(0.24, y1 - y0, 0.015, 0.004), polar(a, r + 0.06, y0), a);
      for (let i = 0; i <= 10; i++) k.add("paint", p.ink, box(i % 5 ? 0.06 : 0.1, 0.014, 0.008, 0.002), polar(a + (i % 5 ? 0.075 : 0.065) / r, r + 0.075, y0 + ((y1 - y0) * i) / 10 - 0.007), a);
      // Dosing pump on the rack side, lifting into the feed main.
      const pz = 1.7 + (1.25 - r) * -1;
      k.add("plastic", p.dark, box(0.34, 0.26, 0.24, 0.03), [0.05, 0.5, pz]);
      k.add("paint", p.concrete, box(0.44, 0.44, 0.34, 0.02), [0, F, pz]);
      k.add("plastic", p.pe, pipe([[-0.18, 0.62, pz], [-0.05, 0.62, pz]], 0.1, 12));
      k.add("plastic", p.pe, pipe([[0, 0.25, r - 0.03], [0, 0.25, r + 0.1], [-0.2, 0.25, r + 0.1], [-0.2, 0.52, pz]], 0.03, 8));
      const rack = -34.2 - t.z;
      k.add("plastic", p.pe, pipe([[-0.2, 0.7, pz], [-0.2, 1.72, pz], [-0.2, 1.72, rack], [-0.2, 2.1, rack]], 0.04, 8, 0.12));
      band([-0.2, 1.0, pz], [-0.2, 1.3, pz], 0.04, tint);
      return;
    }

    if (role === "mix" || role === "drain") {
      // Stainless process vessel: legs, dished ends, a window band all the way round.
      for (let i = 0; i < 4; i++) {
        const a = CAM + deg(45 + i * 90);
        k.add("metal", p.inox, drum(0.075, 0.5, 10), polar(a, r * 0.82, F));
        k.add("metal", p.inox, drum(0.15, 0.03, 12, 0.008), polar(a, r * 0.82, F));
      }
      k.add("metal", p.inox, turned([[0.1, 0.24], [r * 0.5, 0.27], [r * 0.82, 0.34], [r * 0.96, 0.42], [r + 0.01, y0 - 0.03], [r + 0.03, y0 - 0.02], [r + 0.03, y0 + 0.03], [r - 0.05, y0 + 0.03]], 56));
      barrel(t, y0, y1, p.liner);
      quarters(r, y0, y1, "metal", p.inox, 0.045, 0.02);
      for (let i = 0; i < 8; i++) k.add("metal", p.inox, box(0.06, y1 - y0, 0.05, 0.015), polar(CAM + deg(22.5 + i * 45), r - 0.01, y0), CAM + deg(22.5 + i * 45));
      k.add("metal", p.inox, turned([[r - 0.05, y1 - 0.03], [r + 0.05, y1 - 0.02], [r + 0.05, y1 + 0.05], [r + 0.01, y1 + 0.06], [r + 0.01, y1 + 0.18], [r * 0.94, y1 + 0.26], [r * 0.78, h - 0.1], [r * 0.45, h - 0.03], [0, h]], 56));
      k.add("plastic", tint, hoop(r + 0.008, y1 + 0.12, 0.075, 0.012, 56));
      for (let i = 0; i < 16; i++) k.add("metal", p.zinc, box(0.05, 0.1, 0.05, 0.012), polar((i / 16) * Math.PI * 2, r + 0.03, y1 - 0.035), (i / 16) * Math.PI * 2);
      // Oval manway with a clamp bar, and the lamp's post.
      const mw = CAM + deg(120);
      k.add("metal", p.inox, turned([[0.32, 0], [0.32, 0.12], [0.35, 0.12], [0.35, 0.17], [0.3, 0.2], [0, 0.22]], 20), polar(mw, r * 0.55, h - 0.12));
      k.add("metal", p.zinc, box(0.78, 0.04, 0.07, 0.012), polar(mw, r * 0.55, h + 0.1), mw);
      post(polar(CAM, r * 0.62, h - 0.12), 0.18);
      for (const a of [CAM, CAM + Math.PI]) sign(role === "mix" ? "MIX" : "UV", a, r + 0.06, y1 + 0.15, 0.17);

      const back = -34.2 - t.z;
      if (role === "mix") {
        // Agitator: an open lantern over the coupling (which turns), gearbox, finned motor.
        for (let i = 0; i < 4; i++) k.add("paint", p.dark, box(0.06, 0.34, 0.06, 0.012), polar(deg(45 + i * 90), 0.21, h - 0.02), deg(45 + i * 90));
        k.add("paint", p.dark, drum(0.28, 0.05, 20), [0, h - 0.02, 0]);
        k.add("paint", p.dark, turned([[0.28, 0], [0.28, 0.05], [0.24, 0.07], [0.24, 0.22], [0.18, 0.28], [0, 0.28]], 20), [0, h + 0.31, 0]);
        k.add("paint", p.frame, drum(0.17, 0.44, 18), [0, h + 0.58, 0]);
        for (let i = 0; i < 16; i++) k.add("paint", p.frame, box(0.014, 0.34, 0.05, 0.004), polar((i / 16) * Math.PI * 2, 0.18, h + 0.62), (i / 16) * Math.PI * 2);
        k.add("paint", p.dark, turned([[0.21, 0], [0.21, 0.13], [0.16, 0.17], [0, 0.18]], 18), [0, h + 1.0, 0]);
        k.add("paint", p.dark, box(0.2, 0.16, 0.12, 0.02), [0.22, h + 0.72, 0]);
        // Feed main: from the vessel's foot, between tanks A and B, up to the rack.
        const run: P3[] = [[0, 0.3, 0.6], [0, 0.3, r + 0.3], [0, 0.66, r + 0.3], [0, 0.66, 3], [1.75, 0.66, 3], [1.75, 0.66, 7.6], [1.75, 1.72, 7.6], [1.75, 1.72, back], [1.75, 2.12, back]];
        k.add("metal", p.inox, pipe(run, 0.075, 12, 0.18));
        valve([0, 0.66, 2.5], 0.075);
        flange([0, 0.66, 2.72], "z", 0.075);
        flange([1.75, 1.2, 7.6], "y", 0.075);
        band([0.6, 0.66, 3], [1.1, 0.66, 3], 0.075, tint);
        band([1.75, 0.66, 5.2], [1.75, 0.66, 5.7], 0.075, tint);
      } else {
        // UV unit: two lamp chambers on a frame, a lit port on each, and the ballast cabinet.
        const ux = 2.75;
        for (const y of [0.72, 1.14]) {
          k.add("metal", p.inox, pipe([[ux, y, -0.85], [ux, y, 0.85]], 0.15, 18));
          for (const z of [-0.85, 0.85]) k.add("metal", p.inox, pipe([[ux, y, z - 0.03], [ux, y, z + 0.03]], 0.2, 18));
          for (const s of [-1, 1]) {
            k.add("metal", p.inox, pipe([[ux, y, -0.35], [ux + s * 0.18, y, -0.35]], 0.075, 14));
            k.add("lamp", "#b9a5ff", pipe([[ux + s * 0.17, y, -0.35], [ux + s * 0.185, y, -0.35]], 0.05, 14));
          }
        }
        for (const z of [-0.6, 0.6]) {
          for (const s of [-0.2, 0.2]) k.add("galvanised", p.zinc, box(0.05, 1.36, 0.05, 0.008), [ux + s, F, z]);
          k.add("galvanised", p.zinc, box(0.45, 0.05, 0.05, 0.008), [ux, 0.52, z]);
          k.add("galvanised", p.zinc, box(0.45, 0.05, 0.05, 0.008), [ux, 0.94, z]);
        }
        k.add("paint", p.white, box(0.26, 0.5, 0.6, 0.025), [ux, 1.42, 0]);
        k.add("paint", p.ink, box(0.265, 0.1, 0.2, 0.004), [ux, 1.72, 0.1]);
        k.add("metal", p.inox, pipe([[1.2, 0.36, 0], [1.75, 0.36, 0], [1.75, 0.72, 0], [1.75, 0.72, 0.5], [ux, 0.72, 0.5]], 0.065, 12, 0.14));
        k.add("metal", p.inox, pipe([[ux, 1.14, 0.5], [2.2, 1.14, 0.5], [2.2, 1.14, 2.6], [2.2, 0.66, 2.6], [0.2, 0.66, 2.6], [0.2, 0.66, 7.8], [0.2, 2.12, 7.8], [0.2, 2.12, -34.45 - t.z]], 0.065, 12, 0.16));
        band([1.0, 0.66, 2.6], [1.5, 0.66, 2.6], 0.065, tint);
        band([0.2, 0.66, 5.2], [0.2, 0.66, 5.7], 0.065, tint);
        flange([2.2, 1.14, 1.4], "z", 0.065);
        valve([0.2, 0.66, 3.4], 0.065);
      }
      return;
    }

    if (role === "water") {
      // Bolted ring tank: rolled corrugated sheet, uprights, a folded liner over the rim.
      const n = 6, w = deg(21);
      const pitch = (Math.PI * 2) / n;
      const waves = 9, rows = waves * 4;
      const sheet = Array.from({ length: rows + 1 }, (_, i): [number, number] => [r + Math.sin((i / rows) * waves * Math.PI * 2) * 0.03, y0 + ((y1 - y0) * i) / rows]);
      k.add("concrete", p.concrete, turned([[r + 0.35, F - 0.01], [r + 0.35, y0 - 0.02], [r + 0.31, y0], [r - 0.2, y0]], 72));
      barrel(t, y0, y1, p.liner, { n, w });
      for (let i = 0; i < n; i++) {
        const c = CAM + i * pitch;
        k.add("galvanised", p.zinc, turned(sheet, 12, c + w / 2, pitch - w));
        for (const s of [-1, 1]) k.add("galvanised", p.frame, box(0.1, h - y0 + 0.04, 0.14, 0.015), polar(c + (s * w) / 2, r + 0.03, y0), c + (s * w) / 2);
        // Uprights and bolt rows where sheets lap.
        for (const f of [0.33, 0.67]) {
          const a = c + w / 2 + (pitch - w) * f;
          k.add("galvanised", p.zinc, box(0.07, h - y0, 0.07, 0.012), polar(a, r + 0.055, y0), a);
          for (let b = 0; b < 5; b++) k.add("metal", p.inox, box(0.04, 0.04, 0.03, 0.01), polar(a, r + 0.1, y0 + 0.2 + b * 0.38), a);
        }
        // Slot marks at the quarters, the same as every other tank.
        for (const f of [0.25, 0.5, 0.75]) k.add("galvanised", p.zinc, hoop(r - 0.04, y0 + (y1 - y0) * f, 0.045, 0.05, 8, c - w / 2, w));
      }
      k.add("galvanised", p.zinc, turned([[r + 0.02, h - 0.14], [r + 0.09, h - 0.12], [r + 0.09, h - 0.02], [r + 0.07, h], [r - 0.09, h], [r - 0.09, h - 0.14]], 72));
      k.add("plastic", tint, hoop(r + 0.088, h - 0.07, 0.06, 0.008, 72));
      k.add("liner", p.liner, turned([[r - 0.095, y1 - 0.04], [r - 0.095, h]], 56));
      post(polar(CAM, r, h - 0.02), 0.16);
      // Overflow: a weir box on the rim and its down pipe.
      const o = CAM + deg(72);
      k.add("galvanised", p.zinc, box(0.5, 0.4, 0.34, 0.02), polar(o, r + 0.2, h - 0.42), o);
      k.add("plastic", p.dark, pipe([polar(o, r + 0.24, h - 0.4), polar(o, r + 0.24, 0.3), polar(o, r + 0.75, 0.12)], 0.09, 12, 0.2));
      // Steps over the rim for the filter basket.
      const s = CAM - deg(68);
      for (const e of [-0.28, 0.28]) k.add("galvanised", p.zinc, pipe([polar(s + e / r, r + 0.85, 0.1), polar(s + e / r, r + 0.12, h + 0.02), polar(s + e / r, r + 0.12, h + 0.85), polar(s + e / r, r - 0.35, h + 0.85), polar(s + e / r, r - 0.35, h - 0.1)], 0.025, 6, 0.08));
      for (let i = 1; i <= 6; i++) k.add("galvanised", p.zinc, box(0.56, 0.03, 0.16, 0.008), polar(s, r + 0.85 - (0.73 * i) / 7, 0.1 + ((h - 0.08) * i) / 7), s);
      // Roof water arrives over the rim; a pump takes it from the foot to the main.
      const gx = 0.6, gz = 3.4;
      k.add("galvanised", p.zinc, pipe([[gx, 2.17, -33.95 - t.z], [gx, 3.0, -33.95 - t.z], [gx, 3.0, gz], [gx, h - 0.1, gz]], 0.1, 14, 0.28));
      band([gx, 3.0, 4.6], [gx, 3.0, 5.1], 0.1, tint);
      const px = 3.95, pz = 4.15;
      k.add("concrete", p.concrete, box(1.1, 0.16, 0.6, 0.02), [px, F, pz]);
      k.add("paint", p.dark, pipe([[px - 0.1, 0.45, pz], [px + 0.42, 0.45, pz]], 0.15, 16));
      k.add("metal", p.inox, pipe([[px - 0.32, 0.45, pz], [px - 0.14, 0.45, pz]], 0.2, 18));
      k.add("paint", p.dark, box(0.4, 0.14, 0.22, 0.02), [px + 0.15, 0.2, pz]);
      k.add("galvanised", p.zinc, pipe([[px - 0.55, 0.45, pz - 1.1], [px - 0.55, 0.45, pz], [px - 0.3, 0.45, pz]], 0.08, 12, 0.14));
      k.add("galvanised", p.zinc, pipe([[px - 0.23, 0.6, pz], [px - 0.23, 1.72, pz], [px - 0.23, 1.72, -33.95 - t.z], [px - 0.23, 2.1, -33.95 - t.z]], 0.075, 12, 0.18));
      valve([px - 0.23, 1.72, pz + 0.7], 0.075);
      band([px - 0.23, 1.0, pz], [px - 0.23, 1.4, pz], 0.075, tint);
      return;
    }

    if (role === "co2") {
      // Vacuum-insulated vessel on legs, sight slots round it, regulator set and vaporiser.
      const n = 4, w = deg(40);
      k.add("concrete", p.concrete, box(3.1, 0.14, 3.1, 0.03), [0, F, 0]);
      for (let i = 0; i < 4; i++) {
        const a = CAM + deg(45 + i * 90);
        k.add("paint", p.white, box(0.16, y0 - 0.1, 0.16, 0.02), polar(a, r * 0.86, 0.18), a);
        k.add("paint", p.white, box(0.34, 0.04, 0.34, 0.01), polar(a, r * 0.86, 0.19), a);
      }
      k.add("paint", p.white, turned([[0.05, 0.72], [r * 0.4, 0.75], [r * 0.75, 0.86], [r * 0.94, 1.0], [r, y0 - 0.04], [r, y0]], 48));
      slotted(r, y0, y1, n, w, "paint", p.white, p.inox);
      barrel(t, y0, y1, p.night, { n, w });
      for (const f of [0.25, 0.5, 0.75]) k.add("metal", p.inox, hoop(r - 0.03, y0 + (y1 - y0) * f, 0.05, 0.045, 48));
      k.add("paint", p.white, turned([[r, y1], [r, y1 + 0.18], [r * 0.95, y1 + 0.38], [r * 0.8, h - 0.27], [r * 0.5, h - 0.1], [r * 0.2, h - 0.04], [0, h - 0.03]], 48));
      k.add("plastic", tint, hoop(r - 0.002, y1 + 0.12, 0.09, 0.014));
      k.add("metal", p.inox, drum(0.24, 0.09, 16), [0, h - 0.03, 0]);
      for (const a of [CAM + deg(45), CAM - deg(45), CAM + deg(135), CAM - deg(135)]) sign("CO2", a, r + 0.02, y0 + (y1 - y0) * 0.86, 0.22);
      // Lifting lugs and relief stack.
      for (const s of [-1, 1]) k.add("paint", p.white, box(0.05, 0.22, 0.2, 0.015), polar(CAM + (s * Math.PI) / 2, r * 0.7, h - 0.25), CAM + (s * Math.PI) / 2);
      // Bottom pipework, frosted where the liquid leaves.
      k.add("plastic", p.frost, pipe([[0, 0.75, 0], [0, 0.46, 0], [-1.25, 0.46, 0], [-1.25, 0.46, -0.1], [-2.0, 0.46, -0.1]], 0.075, 12, 0.14));
      k.add("metal", p.inox, pipe([[-0.55, 0.46, 0], [-0.55, 0.9, -0.9], [-0.55, 1.5, -1.3]], 0.03, 8));
      valve([-1.55, 0.46, -0.1], 0.06);
      k.add("paint", p.white, box(0.5, 0.62, 0.2, 0.025), polar(CAM, r + 0.12, 0.42), CAM);
      k.add("paint", p.ink, box(0.36, 0.2, 0.02, 0.004), polar(CAM, r + 0.225, 0.74), CAM);
      for (const e of [-0.12, 0.12]) k.add("metal", p.inox, pipe([polar(CAM + e / r, r + 0.2, 0.53), polar(CAM + e / r, r + 0.27, 0.53)], 0.055, 12));
      // Ambient vaporiser: rows of finned tubes, white with frost up to where the gas has warmed.
      const vx = -2.9, vz = -0.1;
      k.add("concrete", p.concrete, box(1.7, 0.1, 1.2, 0.02), [vx, F, vz]);
      for (let i = 0; i < 4; i++)
        for (let j = 0; j < 3; j++) {
          const x = vx - 0.57 + i * 0.38, z = vz - 0.36 + j * 0.36, cold = 1.35 - i * 0.28 + (j % 2) * 0.12;
          for (const ry of [0, Math.PI / 2]) {
            k.add("plastic", p.frost, box(0.3, cold, 0.022, 0.008), [x, 0.42, z], ry + 0.785);
            k.add("metal", p.inox, box(0.27, 2.3 - cold, 0.012, 0.004), [x, 0.42 + cold, z], ry + 0.785);
          }
          k.add("metal", p.inox, drum(0.03, 2.5, 6), [x, 0.32, z]);
        }
      for (let j = 0; j < 3; j++) for (const y of [0.36, 2.78]) k.add(y < 1 ? "plastic" : "metal", y < 1 ? p.frost : p.inox, pipe([[vx - 0.6, y, vz - 0.36 + j * 0.36], [vx + 0.6, y, vz - 0.36 + j * 0.36]], 0.035, 8));
      for (const x of [-0.72, 0.72]) for (const z of [-0.5, 0.5]) k.add("galvanised", p.zinc, box(0.05, 2.75, 0.05, 0.008), [vx + x, 0.12, vz + z]);
      for (const y of [0.3, 2.7]) for (const z of [-0.5, 0.5]) k.add("galvanised", p.zinc, box(1.44, 0.05, 0.05, 0.008), [vx, y, vz + z]);
      k.add("metal", p.inox, pipe([[vx - 0.6, 2.78, vz], [vx - 0.95, 2.78, vz], [vx - 0.95, 2.78, 2.2], [vx - 0.95, 2.68, 2.6], [vx - 0.95, 2.68, -34.5 - t.z]], 0.055, 10, 0.14));
      band([vx - 0.95, 2.78, 1.1], [vx - 0.95, 2.78, 1.5], 0.055, tint);
      return;
    }

    // Heat buffer: a clad and insulated tank, four tall sight slots, caged ladder, railed roof.
    const n = 4, w = deg(44);
    k.add("concrete", p.concrete, turned([[r + 0.4, F - 0.01], [r + 0.4, 0.16], [r + 0.36, 0.2], [r - 0.3, 0.2]], 64));
    k.add("paint", p.clad, turned([[r + 0.04, 0.2], [r + 0.04, 0.3], [r, 0.33], [r, y0]], 64));
    slotted(r, y0, y1, n, w, "paint", p.clad, p.inox);
    barrel(t, y0, y1, p.liner, { n, w });
    for (const f of [0.25, 0.5, 0.75]) k.add("metal", p.inox, hoop(r - 0.04, y0 + (y1 - y0) * f, 0.07, 0.06, 64));
    k.add("paint", p.clad, turned([[r, y1], [r, y1 + 0.42], [r + 0.08, y1 + 0.44], [r + 0.08, y1 + 0.54], [r * 0.6, h - 0.17], [0.45, h - 0.06], [0.45, h], [0.38, h + 0.05], [0, h + 0.06]], 64));
    k.add("plastic", tint, hoop(r - 0.002, y1 + 0.24, 0.14, 0.014, 64));
    // Cladding seams: standing ribs, lapped every quarter.
    for (let i = 0; i < 4; i++) for (const o of [-14, 0, 14]) if (i !== 1 || o) k.add("paint", p.clad, box(0.035, y1 - y0, 0.04, 0.008), polar(CAM + deg(45 + i * 90 + o), r + 0.005, y0), CAM + deg(45 + i * 90 + o));
    // Roof rail with a gap at the ladder.
    const lad = CAM + deg(135), gap = deg(20);
    const rail = Math.PI * 2 - gap;
    const deck = y1 + 0.54;
    for (const y of [0.5, 1.0]) k.add("galvanised", p.zinc, turned([[r - 0.02, deck + y - 0.022], [r + 0.02, deck + y], [r - 0.02, deck + y + 0.022], [r - 0.06, deck + y], [r - 0.02, deck + y - 0.022]], 56, lad + gap / 2, rail));
    k.add("galvanised", p.zinc, hoop(r - 0.03, deck + 0.05, 0.1, 0.015, 56, lad + gap / 2, rail));
    for (let i = 0; i <= 16; i++) {
      const a = lad + gap / 2 + (rail * i) / 16;
      k.add("galvanised", p.zinc, drum(0.022, 1.0, 6), polar(a, r - 0.02, deck));
    }
    const side = (e: number, out: number, y: number): P3 => {
      const [x, , z] = polar(lad, r + out, 0);
      return [x + Math.cos(lad) * e, y, z - Math.sin(lad) * e];
    };
    for (const e of [-0.24, 0.24]) k.add("galvanised", p.zinc, pipe([side(e, 0.2, F), side(e, 0.2, deck + 1.05), side(e, -0.1, deck + 1.05)], 0.026, 6, 0.1));
    for (let y = 0.35; y < deck + 0.2; y += 0.3) k.add("galvanised", p.zinc, pipe([side(-0.24, 0.2, y), side(0.24, 0.2, y)], 0.016, 5));
    for (let y = 1.4; y < deck; y += 1.6) for (const e of [-0.24, 0.24]) k.add("galvanised", p.zinc, pipe([side(e, -0.02, y), side(e, 0.2, y)], 0.018, 5));
    const cage = (i: number): [number, number] => {
      const a = deg(-105 + i * 35);
      return [Math.sin(a) * 0.36, 0.42 + Math.cos(a) * 0.36];
    };
    const arc = Array.from({ length: 7 }, (_, i) => cage(i));
    for (let y = 2.5; y < deck + 1; y += 0.86) k.add("galvanised", p.zinc, pipe(arc.map(([e, o]) => side(e, o, y)), 0.018, 5, 0.08));
    for (const i of [1, 2, 3, 4, 5]) k.add("galvanised", p.zinc, pipe([side(...arc[i], 2.5), side(...arc[i], deck + 0.94)], 0.014, 5));
    // Flow from the top, return to the foot, both lagged.
    const [fx, rx] = [0.55, -0.35];
    k.add("galvanised", p.zinc, pipe([[fx, y1 + 0.2, r - 0.1], [fx, y1 + 0.2, r + 0.5], [fx, 3.05, r + 0.5], [fx, 3.05, -33.95 - t.z], [fx, 2.75, -33.95 - t.z]], 0.13, 14, 0.3));
    k.add("galvanised", p.zinc, pipe([[rx, 0.55, r - 0.1], [rx, 0.55, r + 0.5], [rx, 2.4, r + 0.5], [rx, 2.4, -34.27 - t.z], [rx, 2.7, -34.27 - t.z]], 0.13, 14, 0.3));
    flange([fx, y1 + 0.2, r + 0.1], "z", 0.13);
    flange([rx, 0.55, r + 0.1], "z", 0.13);
    band([fx, 4.4, r + 0.5], [fx, 5, r + 0.5], 0.13, tint);
    band([rx, 1.2, r + 0.5], [rx, 1.6, r + 0.5], 0.13, C.steelLight);
    // Boiler house beside it: louvres, door, flue.
    const bx = 3.85, bz = -1.5;
    k.add("concrete", p.concrete, box(1.9, 0.12, 2.9, 0.02), [bx, F, bz]);
    k.add("paint", p.clad, box(1.6, 2.1, 2.6, 0.05), [bx, 0.16, bz]);
    k.add("paint", p.frame, box(1.68, 0.09, 2.68, 0.03), [bx, 2.24, bz]);
    for (let i = 0; i < 9; i++) k.add("paint", p.dark, box(0.62, 0.05, 0.05, 0.012), [bx - 0.32, 0.7 + i * 0.13, bz - 1.31]);
    k.add("paint", p.frame, box(0.6, 1.75, 0.03, 0.01), [bx + 0.4, 0.26, bz - 1.305]);
    k.add("metal", p.inox, box(0.04, 0.2, 0.05, 0.01), [bx + 0.2, 1.05, bz - 1.33]);
    for (let i = 0; i < 9; i++) for (const s of [-1, 1]) k.add("paint", p.dark, box(0.04, 0.05, 1.1, 0.01), [bx + s * 0.805, 0.8 + i * 0.13, bz + 0.45]);
    k.add("metal", p.inox, turned([[0.19, 0], [0.19, 2.5], [0.23, 2.5], [0.23, 2.56], [0.12, 2.56], [0.12, 2.4]], 18), [bx + 0.35, 2.3, bz + 0.7]);
    k.add("metal", p.inox, turned([[0.02, 2.72], [0.3, 2.68], [0.3, 2.7], [0, 2.86]], 18), [bx + 0.35, 2.3, bz + 0.7]);
    for (let i = 0; i < 3; i++) k.add("metal", p.inox, box(0.02, 0.18, 0.02, 0.004), [bx + 0.35 + Math.sin(i * 2.1) * 0.2, 4.84, bz + 0.7 + Math.cos(i * 2.1) * 0.2]);
    for (const z of [-0.3, 0.3]) k.add("galvanised", p.zinc, pipe([[bx - 0.75, 0.6, bz + z], [bx - 1.2, 0.6, bz + z], [2.2, 0.6, bz + z]], 0.09, 12));
  });

  /* Pipe rack ---------------------------------------------------------- */
  k.at(0, 0, 0);
  const Z = -34.2;
  for (const x of [-54, -46, -38, -30, -22]) {
    for (const z of [Z + 0.42, Z - 0.42]) {
      // Channel posts on base plates.
      k.add("paint", p.frame, box(0.12, 2.98, 0.12, 0.015), [x, F, z]);
      k.add("paint", p.frame, box(0.28, 0.03, 0.28, 0.006), [x, F, z]);
    }
    for (const y of [1.96, 2.5, 2.93]) k.add("paint", p.frame, box(0.1, 0.09, 1.1, 0.012), [x, y, Z]);
    k.add("paint", p.frame, pipe([[x, 0.4, Z + 0.4], [x, 1.8, Z - 0.4]], 0.025, 6));
  }
  /** A main along the rack with clamps at the frames, joints and colour bands between them. */
  const main = (x0: number, x1: number, y: number, z: number, r: number, bucket: string, color: string, tint: string) => {
    k.add(bucket, color, pipe([[x0, y, z], [x1, y, z]], r, 12));
    for (const x of [x0, x1]) k.add(bucket, color, pipe([[x - 0.03, y, z], [x + 0.03, y, z]], r * 1.5, 12));
    for (let x = -50; x < -21; x += 8) if (x > x0 && x < x1) flange([x + 1.2, y, z], "x", r * 0.9, bucket, color);
    for (let x = -52; x < -21; x += 4) if (x - 0.3 > x0 && x + 0.3 < x1) band([x - 0.3, y, z], [x + 0.3, y, z], r, tint);
  };
  main(-55.2, -21, 2.15, -33.95, 0.1, "galvanised", p.zinc, liquidColor.water);
  main(-55.2, -21, 2.14, -34.2, 0.085, "metal", p.inox, liquidColor.mix);
  main(-55.2, -31, 2.13, -34.45, 0.075, "metal", p.inox, liquidColor.drain);
  main(-39, -21, 2.73, -33.95, 0.13, "galvanised", p.zinc, liquidColor.heat);
  main(-39, -21, 2.73, -34.27, 0.13, "galvanised", p.zinc, C.steelLight);
  main(-55.2, -33.9, 2.68, -34.5, 0.055, "metal", p.inox, liquidColor.co2);
  // Cable tray on top: side rails, rungs, three cables; it turns into the building beside grow room V1.
  for (const z of [-0.24, 0.24]) k.add("galvanised", p.zinc, box(27, 0.09, 0.025, 0.006), [-41.5, 3.03, Z + z]);
  for (let x = -54.8; x < -28.2; x += 0.42) k.add("galvanised", p.zinc, plate(0.05, 0.46, 3.055), [x, 0, Z]);
  for (const [dz, r] of [[-0.12, 0.035], [-0.03, 0.028], [0.08, 0.04]]) k.add("plastic", p.dark, pipe([[-54.9, 3.09, Z + dz], [-28.5 + dz, 3.09, Z + dz], [-28.5 + dz, 3.09, -30.1]], r, 6, 0.4));
  // Branches through the wall, each with a sleeve plate.
  const enter = (x: number, from: P3[], r: number, bucket: string, color: string, tint: string) => {
    const y = from[from.length - 1][1];
    k.add(bucket, color, pipe([...from, [x, y, -30.02]], r, 12, r * 2.2));
    k.add("metal", p.inox, pipe([[x, y, -30.13], [x, y, -30.09]], r * 2, 14));
    band([x, y, -32.2], [x, y, -31.8], r, tint);
  };
  enter(-47, [[-47, 2.15, -33.95]], 0.075, "galvanised", p.zinc, liquidColor.water);
  enter(-42, [[-42, 2.14, -34.2], [-42, 2.42, -34.2]], 0.065, "metal", p.inox, liquidColor.mix);
  enter(-35, [[-35, 2.14, -34.2], [-35, 2.42, -34.2]], 0.065, "metal", p.inox, liquidColor.mix);
  enter(-26.2, [[-26.2, 2.73, -33.95]], 0.12, "galvanised", p.zinc, liquidColor.heat);
  enter(-25.6, [[-25.6, 2.73, -34.27], [-25.6, 2.38, -34.27]], 0.12, "galvanised", p.zinc, C.steelLight);

  /* Ground details ------------------------------------------------------ */
  // Bund round the stock and acid tanks: coated walls with a rounded coping, a darker pit and a sump grate.
  const [bx0, bx1, bz0, bz1] = [-45.15, -35.5, -38.75, -34.95];
  const bw = 0.16, bh = 0.42;
  k.add("concrete", p.pit, plate(bx1 - bx0, bz1 - bz0, F + 0.012), [(bx0 + bx1) / 2, 0, (bz0 + bz1) / 2]);
  for (const z of [bz0, bz1]) k.add("concrete", p.concrete, box(bx1 - bx0 + bw, bh, bw, 0.03), [(bx0 + bx1) / 2, F - 0.01, z]);
  for (const x of [bx0, bx1]) k.add("concrete", p.concrete, box(bw, bh, bz1 - bz0 - bw, 0.03), [x, F - 0.01, (bz0 + bz1) / 2]);
  // Drain channel along the service lane, with its grate bars.
  const gz = -39.65;
  k.add("concrete", p.night, plate(12.4, 0.26, F + 0.012), [-39.6, 0, gz]);
  for (const s of [-0.15, 0.15]) k.add("galvanised", p.zinc, box(12.4, 0.022, 0.04, 0.004), [-39.6, F, gz + s]);
  for (let x = -45.7; x < -33.4; x += 0.16) k.add("galvanised", p.zinc, plate(0.06, 0.28, F + 0.02), [x, 0, gz]);
  // Low supports under the feed runs.
  for (const [x, z] of [[-41.75, -39.2], [-38.2, -39.2], [-42.6, -39.6]]) {
    k.add("galvanised", p.zinc, box(0.06, 0.52, 0.06, 0.008), [x, F, z]);
    k.add("galvanised", p.zinc, box(0.24, 0.04, 0.08, 0.008), [x, F + 0.49, z]);
  }
  // Bollards where the tanker backs up to the CO2 and boiler side.
  for (const x of [-34.6, -32.4, -30.2, -28, -21.2, -18.9]) {
    k.add("paint", p.frame, turned([[0.1, 0], [0.1, 0.92], [0.07, 0.98], [0, 1]], 14), [x, F, -44.6]);
    k.add("paint", p.white, hoop(0.1, F + 0.74, 0.12, 0.006, 14), [x, 0, -44.6]);
    k.add("metal", p.inox, drum(0.17, 0.03, 14, 0.008), [x, F, -44.6]);
  }
  return k.build();
}

/**
 * What casts the yard's shadows: plain volumes just inside the real ones. A
 * shadow texel is 12 cm here, so bolts and rungs would only cost triangles.
 */
export function buildShadowCaster() {
  const k = new Kit();
  const add = (g: BufferGeometry, p?: P3) => k.add("s", "#000000", g, p);
  for (const { x, z, r, h, role } of TANKS) {
    k.at(x, 0, z);
    if (role === "water") add(turned([[r - 0.12, 0.1], [r, 0.1], [r, h], [r - 0.12, h], [r - 0.12, 0.1]], 48));
    else {
      const foot = role === "co2" ? 0.85 : role === "mix" || role === "drain" ? 0.35 : F;
      const [, y1] = span({ x, z, r, h, role } as Tank);
      add(turned([[0, foot], [r - 0.04, foot], [r - 0.04, y1 + 0.1], [r * 0.6, h - 0.12], [0, h - 0.06]], 28));
    }
    if (role === "co2") for (let i = 0; i < 4; i++) add(box(0.16, 0.9, 0.16), polar(CAM + deg(45 + i * 90), r * 0.86, F));
    if (role === "mix") add(drum(0.2, 1.15, 10), [0, h, 0]);
  }
  k.at(0, 0, 0);
  add(box(1.6, 2.2, 2.6), [-19.65, F, -41.5]);
  add(drum(0.18, 2.7, 10), [-19.3, 2.2, -40.8]);
  add(box(1.4, 2.6, 0.95), [-33.4, 0.1, -40.1]);
  add(box(0.4, 1.3, 1.7), [-35.65, 0.5, -42.6]);
  add(box(34, 0.18, 0.7), [-38.1, 2.05, -34.2]);
  add(box(18, 0.24, 0.6), [-30, 2.6, -34.1]);
  for (const x of [-54, -46, -38, -30, -22]) for (const z of [-33.78, -34.62]) add(box(0.12, 2.95, 0.12), [x, F, z]);
  for (const x of [-34.6, -32.4, -30.2, -28, -21.2, -18.9]) add(drum(0.1, 0.98, 8), [x, F, -44.6]);
  return k.build().s;
}

/** The parts of the agitator that turn: coupling, shaft and blades, about the tank's axis. */
export function buildAgitator(h: number) {
  const inox = palette().inox;
  const k = new Kit();
  k.add("a", inox, drum(0.05, h - 0.3, 10), [0, 0.6, 0]);
  k.add("a", inox, drum(0.13, 0.06, 6, 0.01), [0, h + 0.08, 0]);
  k.add("a", inox, drum(0.13, 0.06, 6, 0.01), [0, h + 0.16, 0]);
  for (let i = 0; i < 3; i++) k.add("a", inox, box(0.8, 0.16, 0.03, 0.008).rotateX(0.5), polar((i / 3) * Math.PI * 2, 0.45, h * 0.62), (i / 3) * Math.PI * 2 + Math.PI / 2);
  return k.build().a;
}

/** The basin's float: a buoy with a reading mast, riding the water. */
export function buildFloat() {
  const p = palette();
  const k = new Kit();
  k.add("f", p.white, turned([[0, -0.12], [0.22, -0.1], [0.34, 0.02], [0.34, 0.06], [0.24, 0.16], [0, 0.18]], 20));
  k.add("f", p.dark, hoop(0.335, 0.04, 0.06, 0.012, 20));
  k.add("f", p.dark, drum(0.025, 0.7, 8), [0, 0.16, 0]);
  k.add("f", p.white, box(0.2, 0.14, 0.02, 0.006), [0.1, 0.7, 0]);
  return k.build().f;
}

/** Soft contact shade under everything that stands in the yard. */
export const YARD_SHADE = [
  ...TANKS.map((t) => ({ x: t.x, z: t.z, w: t.r * 1.5, d: t.r * 1.5, spread: 0.5 + t.r * 0.42, k: 1 })),
  { x: -19.65, z: -41.5, w: 1.6, d: 2.6, spread: 0.7 },
  { x: -33.4, z: -40.1, w: 1.4, d: 1, spread: 0.6 },
];
