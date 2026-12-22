import { BufferAttribute, BufferGeometry } from "three";
import { C, isDark } from "@/lib/theme";
import { mix } from "@/lib/skins";
import { CAMPUS_OUTLINE, CAMPUS_SLAB, CHARGE_PADS, STATIONS, TRUCK_YARD, ZONE_BY_ID, ZONES } from "@/sim/layout";
import type { Zone, ZoneId } from "@/sim/types";
import { Pen, SIDES, type Tag } from "./geo-kit";

/**
 * The buildings as a cut-away architectural model. Every wall is cut at knee
 * height: an insulated panel with real thickness whose cut face shows pale.
 * Above the cut, the same walls carry on as a light translucent sheet with
 * windows, doors, columns and a coping; Facility.tsx fades that sheet out on
 * the sides that face the camera, so no wall ever stands in front of a room.
 *
 * All of it is a handful of merged meshes, one per finish.
 */
const T = 0.2;
const CUT = 0.55;
export const FLOOR_Y = 0.05;
const PAINT = FLOOR_Y + 0.006;

type Kind = "amr" | "door" | "pass" | "dock";
interface Opening {
  at: number;
  w: number;
  h: number;
  kind: Kind;
}
interface Wall {
  zone: number;
  /** 0 north, 1 east, 2 south, 3 west: the way its outer face looks. */
  side: number;
  /** Fixed coordinate, and the run along the other axis. */
  c: number;
  a: number;
  b: number;
  h: number;
  glazed: boolean;
  open: Opening[];
}

/** Walls that belong to someone else (the glasshouse envelope) or are not walls (the yard's bund). */
const WALLED: ZoneId[] = ["PROP", "V1", "V2", "HARV", "QA", "PACK", "COLD"];

const amr = (at: number): Opening => ({ at, w: 2.6, h: 2.8, kind: "amr" });
const door = (at: number): Opening => ({ at, w: 1.05, h: 2.15, kind: "door" });
const line = (): Opening => ({ at: -21, w: 2.1, h: 2.2, kind: "pass" });
const dock = (at: number): Opening => ({ at, w: 3.5, h: 3.45, kind: "dock" });

/** Openings per zone and side. AMR doors come from STATIONS; the process line passes through Harvest, QA and Pack. */
const OPENINGS: Partial<Record<ZoneId, Partial<Record<number, Opening[]>>>> = {
  PROP: { 0: [door(-41.4)], 2: [door(-43.4)] },
  V1: { 0: [door(-29.75)], 2: [door(-35.6)] },
  V2: { 0: [door(-10.75)], 2: [door(-16.6)] },
  HARV: { 0: [door(17.5)], 1: [line()], 2: [door(16.5)] },
  QA: { 0: [door(25)], 1: [line()], 2: [door(29.5)], 3: [line()] },
  PACK: { 0: [door(48)], 2: [door(42)], 3: [line()] },
  COLD: { 0: [door(38.6)], 2: [dock(43), dock(49), dock(55), door(39.8)] },
};

function wallsOf(z: Zone, zi: number): Wall[] {
  const [x0, z0, x1, z1] = z.bounds;
  const stations = Object.values(STATIONS).filter((s) => s.door[0] > x0 && s.door[0] < x1);
  const open = (side: number, at?: number) =>
    [...(OPENINGS[z.id]?.[side] ?? []), ...(at === undefined ? [] : stations.filter((s) => s.door[1] === at).map((s) => amr(s.door[0])))].sort((p, q) => p.at - q.at);
  const h = z.wallHeight;
  // The sides on the corridor are glazed: a viewing strip into every room.
  return [
    { zone: zi, side: 0, c: z0, a: x0 - T / 2, b: x1 + T / 2, h, glazed: z0 === 4, open: open(0, z0) },
    { zone: zi, side: 2, c: z1, a: x0 - T / 2, b: x1 + T / 2, h, glazed: z1 === -4, open: open(2, z1) },
    { zone: zi, side: 1, c: x1, a: z0 + T / 2, b: z1 - T / 2, h, glazed: false, open: open(1) },
    { zone: zi, side: 3, c: x0, a: z0 + T / 2, b: z1 - T / 2, h, glazed: false, open: open(3) },
  ];
}

/** The grey as bright as a colour. */
function greyOf(hex: string) {
  const c = parseInt(hex.slice(1), 16);
  const l = Math.round(0.2126 * ((c >> 16) & 255) + 0.7152 * ((c >> 8) & 255) + 0.0722 * (c & 255)).toString(16).padStart(2, "0");
  return `#${l}${l}${l}`;
}

/** The palette of the shell in the look on screen: neutrals only, floors a step lighter than the slab they sit on. */
export function shellColors() {
  const d = isDark();
  // Neutrals carry the building: a tinted look colours its dark floors only a little, or they become the loudest thing on screen.
  const slab = d ? mix(C.campus, greyOf(C.campus), 0.65) : C.campus;
  const pale = d ? mix(C.white, greyOf(C.white), 0.5) : C.line;
  const n = (k: number) => mix(slab, pale, k);
  const campus = d ? n(0.06) : C.campus;
  const floor = n(d ? 0.12 : 0.24);
  const tint = (hue: string, k = d ? 0.035 : 0.06) => mix(floor, hue, k);
  return {
    campus,
    kerb: d ? n(0.3) : n(0.22),
    corridor: d ? n(0.08) : n(0.4),
    walk: d ? n(0.14) : n(0.24),
    asphalt: d ? n(0.13) : n(0.46),
    joint: d ? n(0.04) : n(0.4),
    floor,
    floors: {
      PROP: tint("#6fae7a"),
      V1: tint("#8f86c8"),
      V2: tint("#8f86c8"),
      HARV: tint("#c9b27a"),
      QA: tint("#7fa6bf"),
      PACK: floor,
      COLD: tint("#6fa6c8"),
      GH: d ? n(0.12) : n(0.3),
      UTIL: d ? n(0.1) : n(0.34),
    } as Record<ZoneId, string>,
    paint: d ? n(0.66) : "#ffffff",
    faint: d ? n(0.42) : n(0.02),
    yard: d ? n(0.62) : "#ffffff",
    /** Safety marking: a dull ochre, well away from the amber that means "watch". */
    safety: d ? mix("#a08d54", C.campus, 0.12) : "#a88d42",
    drain: d ? mix(C.campus, "#000000", 0.55) : n(0.62),
    wall: d ? n(0.6) : mix(C.wall, C.line, 0.07),
    plinth: d ? n(0.24) : n(0.36),
    skin: d ? n(0.5) : n(0.34),
    core: d ? mix(C.white, "#ffffff", 0.55) : "#ffffff",
    steel: d ? n(0.85) : mix(C.steelLight, "#ffffff", 0.25),
    dark: d ? n(0.05) : mix(C.steel, C.ink, 0.35),
    leaf: d ? n(0.3) : mix(C.steelLight, C.steel, 0.35),
    panel: d ? n(0.62) : mix(C.wallEdge, "#ffffff", 0.35),
    glass: C.glassEdge,
    cope: d ? mix(C.white, "#ffffff", 0.3) : mix(C.wallEdge, "#ffffff", 0.1),
  };
}
type Colors = ReturnType<typeof shellColors>;

/** Runs of wall between its openings. */
function runs(w: Wall) {
  const out: [number, number][] = [];
  let p = w.a;
  for (const o of w.open) {
    out.push([p, o.at - o.w / 2]);
    p = o.at + o.w / 2;
  }
  out.push([p, w.b]);
  return out;
}

/** A box given along a wall: from s0 to s1 along the run, half thickness t (or an offset range) across it. */
function along(p: Pen, w: Wall, s0: number, s1: number, y0: number, y1: number, t: number | [number, number], color: string, a = 1, tag?: Tag, sides?: number) {
  const [t0, t1] = typeof t === "number" ? [-t, t] : t;
  if (w.side % 2 === 0) p.box(s0, y0, w.c + t0, s1, y1, w.c + t1, color, a, tag, sides);
  else p.box(w.c + t0, y0, s0, w.c + t1, y1, s1, color, a, tag, sides);
}

const COLUMN = 0.17;
/** Column centres: both ends and an even bay of about 6.5 m, skipping any that would stand in a doorway. */
function columns(w: Wall) {
  const n = Math.max(1, Math.round((w.b - w.a) / 6.5));
  return Array.from({ length: n + 1 }, (_, i) => w.a + COLUMN + ((w.b - w.a - 2 * COLUMN) * i) / n).filter((s) => w.open.every((o) => Math.abs(o.at - s) > o.w / 2 + 0.35));
}

export function buildShell(col: Colors) {
  const d = isDark();
  const solid = new Pen();
  const steel = new Pen();
  const sheet = new Pen(true);
  const edges: number[] = [];
  const edgeTag: number[] = [];
  const seg = (w: Wall, s0: number, y0: number, s1: number, y1: number) => {
    for (const [s, y] of [[s0, y0], [s1, y1]]) {
      if (w.side % 2 === 0) edges.push(s, y, w.c);
      else edges.push(w.c, y, s);
      edgeTag.push(w.side, w.zone);
    }
  };

  ZONES.forEach((z, zi) => {
    if (!WALLED.includes(z.id)) return;
    for (const w of wallsOf(z, zi)) {
      const tag: Tag = [w.side, zi];
      // Which way is outdoors, across the wall.
      const out = w.side === 1 || w.side === 2 ? 1 : -1;
      const cols = columns(w);

      /* Below the cut: solid, with the panel's pale core showing. */
      for (const [s0, s1] of runs(w)) {
        if (s1 - s0 < 0.05) continue;
        along(solid, w, s0, s1, 0, 0.16, T / 2 + 0.05, col.plinth);
        along(solid, w, s0, s1, 0.16, CUT, T / 2, col.wall);
        along(solid, w, s0, s1, CUT, CUT + 0.012, T / 2, col.skin);
        along(solid, w, s0 + 0.035, s1 - 0.035, CUT + 0.012, CUT + 0.02, T / 2 - 0.035, col.core, 1, undefined, SIDES.yp);
      }
      for (const s of cols) {
        along(steel, w, s - COLUMN, s + COLUMN, 0, CUT + 0.05, COLUMN, col.steel);
        along(steel, w, s - COLUMN + 0.04, s + COLUMN - 0.04, CUT + 0.05, CUT + 0.056, COLUMN - 0.04, col.core, 1, undefined, SIDES.yp);
        along(steel, w, s - COLUMN - 0.07, s + COLUMN + 0.07, 0, 0.07, COLUMN + 0.07, col.steel);
      }

      /* Above it: the sheet. */
      const lite = !w.glazed ? null : ([1.0, Math.min(2.7, w.h - 0.8)] as const);
      const panel = (s0: number, s1: number, y0: number, y1: number, a = d ? 0.28 : 0.2) => along(sheet, w, s0, s1, y0, y1, T / 2, col.panel, a, tag, 63 & ~SIDES.yp & ~SIDES.yn);
      for (const [s0, s1] of runs(w)) {
        if (s1 - s0 < 0.05) continue;
        const y0 = CUT + 0.02;
        const top = w.h - 0.09;
        if (lite) {
          panel(s0, s1, y0, lite[0]);
          along(sheet, w, s0, s1, lite[0], lite[1], 0.03, col.glass, 0.13, tag, 63 & ~SIDES.yp & ~SIDES.yn);
          panel(s0, s1, lite[1], top);
          // Window frame: sill, head and mullions about every 2 m.
          along(sheet, w, s0, s1, lite[0] - 0.04, lite[0] + 0.04, T / 2 + 0.02, col.cope, 0.6, tag);
          along(sheet, w, s0, s1, lite[1] - 0.04, lite[1] + 0.04, T / 2 + 0.02, col.cope, 0.45, tag);
          const n = Math.max(1, Math.round((s1 - s0) / 2));
          for (let i = 0; i <= n; i++) {
            const s = s0 + 0.03 + ((s1 - s0 - 0.06) * i) / n;
            along(sheet, w, s - 0.03, s + 0.03, lite[0], lite[1], 0.05, col.cope, 0.5, tag);
          }
        } else panel(s0, s1, y0, top);
      }
      for (const o of w.open) if (o.h < w.h - 0.2) panel(o.at - o.w / 2, o.at + o.w / 2, o.h + (o.kind === "amr" ? 0.4 : 0.08), w.h - 0.09);
      for (const s of cols) along(sheet, w, s - 0.09, s + 0.09, CUT + 0.056, w.h - 0.09, T / 2 + 0.03, col.steel, 0.55, tag);
      // Coping: the roof's edge, and all of the roof there is.
      along(sheet, w, w.a - 0.04, w.b + 0.04, w.h - 0.09, w.h, T / 2 + 0.02, col.cope, 0.7, tag, 63);
      along(sheet, w, w.a, w.b, w.h - 0.42, w.h - 0.36, [out * 0.1 - 0.05, out * 0.1 + 0.05], col.steel, 0.35, tag);
      seg(w, w.a, w.h, w.b, w.h);
      seg(w, w.a, CUT, w.a, w.h);
      seg(w, w.b, CUT, w.b, w.h);

      /* Doors. */
      for (const o of w.open) {
        const l = o.at - o.w / 2, r = o.at + o.w / 2;
        if (o.kind === "amr") {
          // A high-speed door, rolled up: guides, drum housing, threshold and a bollard each side.
          for (const s of [l, r]) along(steel, w, s - 0.09, s + 0.09, 0, o.h, T / 2 + 0.07, col.steel);
          along(steel, w, l - 0.16, r + 0.16, o.h, o.h + 0.38, [out > 0 ? -0.13 : -0.3, out > 0 ? 0.3 : 0.13], col.steel, 1, undefined, 63);
          along(steel, w, l + 0.09, r - 0.09, o.h - 0.14, o.h, 0.03, col.dark, 1, undefined, 63);
          along(steel, w, l + 0.09, r - 0.09, 0, FLOOR_Y + 0.012, T / 2 + 0.07, col.skin);
          for (const s of [l - 0.42, r + 0.42]) {
            const across = w.c + out * 0.42;
            const [px, pz] = w.side % 2 === 0 ? [s, across] : [across, s];
            steel.post(px, pz, 0.075, 0, 0.8, col.safety, col.core);
            steel.post(px, pz, 0.13, 0, 0.07, col.steel);
          }
        } else if (o.kind === "door") {
          for (const s of [l, r]) along(steel, w, s - 0.04, s + 0.04, 0, CUT + 0.03, T / 2 + 0.03, col.steel);
          along(steel, w, l + 0.04, r - 0.04, 0.06, CUT + 0.01, 0.03, col.leaf);
          for (const s of [l, r]) along(sheet, w, s - 0.04, s + 0.04, CUT + 0.03, o.h, T / 2 + 0.03, col.cope, 0.75, tag);
          along(sheet, w, l - 0.04, r + 0.04, o.h, o.h + 0.08, T / 2 + 0.03, col.cope, 0.75, tag);
          along(sheet, w, l + 0.04, r - 0.04, CUT + 0.01, o.h, 0.03, col.leaf, 0.6, tag);
          along(sheet, w, r - 0.22, r - 0.14, 1.0, 1.06, 0.09, col.cope, 0.9, tag);
        } else {
          for (const s of [l, r]) along(steel, w, s - 0.05, s + 0.05, 0, o.kind === "dock" ? CUT + 0.03 : o.h, T / 2 + 0.03, col.steel);
          if (o.kind === "pass") along(steel, w, l - 0.05, r + 0.05, o.h, o.h + 0.1, T / 2 + 0.03, col.steel, 1, undefined, 63);
        }
      }
    }
  });

  const line = new BufferGeometry();
  line.setAttribute("position", new BufferAttribute(new Float32Array(edges), 3));
  line.setAttribute("aWall", new BufferAttribute(new Float32Array(edgeTag), 2));

  bund(solid, col);
  kerb(solid, col);
  chargers(steel, solid, col);
  return { solid: solid.build(), steel: steel.build(), sheet: sheet.build(), line };
}

/** The utilities yard: a low concrete bund that would hold a spill. */
function bund(p: Pen, col: Colors) {
  const [x0, z0, x1, z1] = ZONE_BY_ID.UTIL.bounds;
  const t = 0.14, h = 0.42;
  for (const [a, b, c, d] of [[x0 - t, z0 - t, x1 + t, z0 + t], [x0 - t, z1 - t, x1 + t, z1 + t], [x0 - t, z0 + t, x0 + t, z1 - t], [x1 - t, z0 + t, x1 + t, z1 - t]]) {
    p.box(a, 0, b, c, h, d, col.wall);
    p.box(a + 0.05, h, b + 0.05, c - 0.05, h + 0.012, d - 0.05, col.core, 1, undefined, SIDES.yp);
  }
}

/** Kerb stones round the campus: the clean edge between the model and the map. */
function kerb(p: Pen, col: Colors) {
  const t = 0.3, h = 0.13;
  CAMPUS_OUTLINE.forEach(([ax, az], i) => {
    const [bx, bz] = CAMPUS_OUTLINE[(i + 1) % CAMPUS_OUTLINE.length];
    const [x0, x1] = [Math.min(ax, bx), Math.max(ax, bx)], [z0, z1] = [Math.min(az, bz), Math.max(az, bz)];
    // The trucks' way in is flush.
    const flush = az === 48 && bz === 48;
    p.box(x0 - t / 2, 0, z0 - t / 2, x1 + t / 2, flush ? 0.035 : h, z1 + t / 2, col.kerb);
  });
}

/** AMR chargers: a contact post beside each pad, its arm reaching to the robot's flank. */
function chargers(steel: Pen, solid: Pen, col: Colors) {
  for (const [x, z] of CHARGE_PADS) {
    const px = x - 1.42;
    solid.box(px - 0.2, 0, z - 0.42, px + 0.2, 0.94, z + 0.42, col.wall);
    solid.box(px - 0.16, 0.94, z - 0.38, px + 0.16, 0.97, z + 0.38, col.skin);
    steel.box(px - 0.24, 0, z - 0.46, px + 0.24, FLOOR_Y + 0.04, z + 0.46, col.dark);
    steel.box(px + 0.2, 0.2, z - 0.24, px + 0.215, 0.62, z + 0.24, col.dark);
    steel.box(px + 0.2, 0.22, z - 0.16, px + 0.66, 0.27, z + 0.16, col.steel, 1, undefined, 63);
    for (const dz of [-0.09, 0.09]) steel.box(px + 0.66, 0.225, z + dz - 0.03, px + 0.72, 0.265, z + dz + 0.03, "#b98a5a", 1, undefined, 63);
    // The plate itself: a low ramped tray with a dark mat and its coil.
    steel.box(x - 0.6, 0, z - 0.85, x + 0.6, FLOOR_Y + 0.02, z + 0.85, col.steel);
    steel.box(x - 0.53, FLOOR_Y, z - 0.78, x + 0.53, FLOOR_Y + 0.026, z + 0.78, col.dark);
  }
}

/* Floors -------------------------------------------------------------- */

/** Stencilled digits, seven segments each: a, b, c, d, e, f, g. */
const DIGIT = ["abcdef", "bc", "abged", "abgcd", "fgbc", "afgcd", "afgedc", "abc", "abcdefg", "abcdfg"];
function digit(p: Pen, n: number, x: number, z: number, s: number, y: number, color: string) {
  const t = s * 0.17, w = s * 0.55, g = t * 0.22;
  const seg: Record<string, [number, number, number, number]> = {
    a: [0, s - t, w, s], g: [0, (s - t) / 2, w, (s + t) / 2], d: [0, 0, w, t],
    f: [0, s / 2 + g, t, s - t - g], b: [w - t, s / 2 + g, w, s - t - g], e: [0, t + g, t, s / 2 - g], c: [w - t, t + g, w, s / 2 - g],
  };
  // Read from the north: right is -x, up is +z.
  for (const k of DIGIT[n]) {
    const [u0, v0, u1, v1] = seg[k];
    p.flat(x + w / 2 - u1, z - s / 2 + v0, x + w / 2 - u0, z - s / 2 + v1, y, color);
  }
}

/** Lane arrow: shaft and head, pointing along +x or -x. */
function arrow(p: Pen, x: number, z: number, dir: 1 | -1, color: string) {
  const y = PAINT;
  p.flat(Math.min(x - dir * 0.85, x + dir * 0.1), z - 0.07, Math.max(x - dir * 0.85, x + dir * 0.1), z + 0.07, y, color);
  const tip: [number, number, number][] = [[x + dir * 0.75, y, z], [x + dir * 0.05, y, z - 0.26], [x + dir * 0.05, y, z + 0.26]];
  p.poly(dir === 1 ? tip : [tip[0], tip[2], tip[1]], [0, 1, 0], color);
}

/** Slanted keep-clear hatching, clipped to a rectangle. */
function hatch(p: Pen, x0: number, z0: number, x1: number, z1: number, step: number, t: number, y: number, color: string) {
  const d = z1 - z0;
  type P = [number, number];
  const cut = (pts: P[], lim: number, sign: 1 | -1) =>
    pts.flatMap((a, i): P[] => {
      const b = pts[(i + 1) % pts.length];
      const ia = (a[0] - lim) * sign >= 0, ib = (b[0] - lim) * sign >= 0;
      const k = (lim - a[0]) / (b[0] - a[0]);
      const m: P = [lim, a[1] + (b[1] - a[1]) * k];
      return ia ? (ib ? [a] : [a, m]) : ib ? [m] : [];
    });
  for (let x = x0 - d; x < x1; x += step) {
    const pts = cut(cut([[x + d, z1], [x + d + t, z1], [x + t, z0], [x, z0]], x0, 1), x1, -1);
    if (pts.length > 2) p.poly(pts.map(([px, pz]) => [px, y, pz]), [0, 1, 0], color);
  }
}

const CROSSINGS = [-39, -20, 21, 38];

export function buildFloors(col: Colors) {
  const concrete = new Pen();
  const epoxy = new Pen();
  const asphalt = new Pen();

  for (const [x0, z0, x1, z1] of CAMPUS_SLAB) concrete.flat(x0, z0, x1, z1, 0.02, col.campus);
  for (const z of ZONES) {
    const [x0, z0, x1, z1] = z.bounds;
    const raw = z.id === "GH" || z.id === "UTIL";
    (raw ? concrete : epoxy).flat(x0, z0, x1, z1, FLOOR_Y, col.floors[z.id]);
    if (raw) continue;
    const joint = mix(col.floors[z.id], col.joint, 0.55);
    for (let x = x0 + 6; x < x1 - 2; x += 6) epoxy.flat(x - 0.015, z0, x + 0.015, z1, FLOOR_Y + 0.002, joint);
    for (let q = z0 + 6.5; q < z1 - 2; q += 6.5) epoxy.flat(x0, q - 0.015, x1, q + 0.015, FLOOR_Y + 0.002, joint);
    // A walkway line just inside the walls.
    epoxy.frame(x0 + 0.45, z0 + 0.45, x1 - 0.45, z1 - 0.45, 0.07, PAINT - 0.002, col.faint);
  }

  /* Station bays: where a robot stops, and the lane from the door to it. */
  for (const [id, s] of Object.entries(STATIONS)) {
    if (id[0] === "G") continue;
    const [x, z] = s.at, [, dz] = s.door;
    const [a, b] = [Math.min(z, dz), Math.max(z, dz)];
    const inn = dz < 0 ? [b - 0.25, a + 1.35] : [a + 0.25, b - 1.35];
    for (const sx of [-1, 1]) epoxy.flat(x + sx * 0.95 - 0.045, Math.min(...inn), x + sx * 0.95 + 0.045, Math.max(...inn), PAINT, col.safety);
    epoxy.frame(x - 0.95, z - 1.3, x + 0.95, z + 1.3, 0.09, PAINT, col.safety);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) epoxy.flat(x + sx * 0.72 - 0.14, z + sz * 1.06 - 0.03, x + sx * 0.72 + 0.14, z + sz * 1.06 + 0.03, PAINT, col.paint);
  }

  /* Slot drains, in the wet rooms. */
  const drain = (x0: number, z0: number, x1: number, z1: number) => {
    epoxy.flat(x0 - 0.05, z0 - 0.05, x1 + 0.05, z1 + 0.05, PAINT, col.skin);
    epoxy.flat(x0, z0, x1, z1, PAINT + 0.002, col.drain);
    const long = x1 - x0 > z1 - z0;
    for (let s = (long ? x0 : z0) + 1; s < (long ? x1 : z1) - 0.2; s += 1)
      if (long) epoxy.flat(s - 0.03, z0, s + 0.03, z1, PAINT + 0.004, col.skin);
      else epoxy.flat(x0, s - 0.03, x1, s + 0.03, PAINT + 0.004, col.skin);
  };
  drain(3.5, -18.4, 18.5, -18.22);
  drain(40.5, -18.4, 56.5, -18.22);
  drain(-52.4, -27.5, -52.22, -10);
  drain(-29.85, -28, -29.65, -10.5);
  drain(-10.85, -28, -10.65, -10.5);
  drain(19.9, 9, 20.08, 27);

  /* The spine: polished concrete, two lanes, a walkway each side. */
  concrete.flat(-59, -3.9, 59, 3.9, FLOOR_Y - 0.004, col.corridor);
  for (const s of [-1, 1]) {
    epoxy.flat(-58.8, Math.min(s * 2.75, s * 3.75), 58.8, Math.max(s * 2.75, s * 3.75), FLOOR_Y, col.walk);
    // Lane edges, broken where a door's traffic crosses them.
    const cuts = [...Object.values(STATIONS).filter((q) => Math.sign(q.door[1]) === s).map((q) => q.door[0]), ...(s < 0 ? [0] : []), ...CROSSINGS].sort((a, b) => a - b);
    let x = -58.8;
    for (const c of [...cuts, 60.3]) {
      epoxy.flat(x, s * 2.65 - 0.05, Math.min(58.8, c - 1.5), s * 2.65 + 0.05, PAINT, col.paint);
      x = c + 1.5;
    }
    // Give way before joining the lanes.
    for (const c of cuts) if (!CROSSINGS.includes(c)) for (let k = -2; k <= 2; k++) epoxy.flat(c + k * 0.5 - 0.17, s * 2.65 - 0.11, c + k * 0.5 + 0.17, s * 2.65 + 0.11, PAINT, col.paint);
  }
  for (let x = -58; x < 58; x += 2.4) if (CROSSINGS.every((c) => Math.abs(c - x - 0.6) > 2.6)) epoxy.flat(x, -0.05, x + 1.2, 0.05, PAINT, col.paint);
  for (const c of CROSSINGS) {
    for (let k = -3; k <= 3; k++) epoxy.flat(c - 1.1, k * 0.72 - 0.18, c + 1.1, k * 0.72 + 0.18, PAINT, col.paint);
    // Stop bars: eastbound robots keep north of the centre line, westbound south.
    epoxy.flat(c - 1.85, -2.45, c - 1.6, -0.2, PAINT, col.paint);
    epoxy.flat(c + 1.6, 0.2, c + 1.85, 2.45, PAINT, col.paint);
  }
  for (let x = -52; x < 56; x += 14) {
    arrow(epoxy, x, -1.3, 1, col.paint);
    arrow(epoxy, x + 7, 1.3, -1, col.paint);
  }

  /* AMR hub. */
  epoxy.flat(-1.85, -25, 1.85, -3.9, FLOOR_Y, col.floor);
  epoxy.frame(-1.8, -24.7, 1.8, -5.6, 0.07, PAINT, col.faint);
  CHARGE_PADS.forEach(([x, z], i) => {
    epoxy.frame(x - 0.82, z - 1.15, x + 0.82, z + 1.15, 0.07, PAINT, col.safety);
    // The coil under the mat, drawn as the maker prints it on top.
    epoxy.frame(x - 0.34, z - 0.5, x + 0.34, z + 0.5, 0.045, FLOOR_Y + 0.029, col.paint);
    epoxy.frame(x - 0.2, z - 0.36, x + 0.2, z + 0.36, 0.03, FLOOR_Y + 0.029, col.faint);
    digit(epoxy, i + 1, x + 1.28, z, 0.62, PAINT, col.paint);
  });

  /* Truck yard: asphalt, three bays, a stop line and a drain across the front. */
  const [yx0, , yx1, yz1] = TRUCK_YARD;
  asphalt.flat(yx0 - 0.6, 32.15, yx1 - 0.35, yz1 + 0.6, 0.03, col.asphalt);
  const y = 0.037;
  for (const x of [40, 46, 52, 58]) asphalt.flat(x - 0.07, 33.4, x + 0.07, 46.6, y, col.yard);
  for (const x of [43, 49, 55]) {
    hatch(asphalt, x - 1.6, 32.35, x + 1.6, 33.5, 0.62, 0.24, y, col.safety);
    // Guide lines for the trailer's wheels.
    for (const s of [-1, 1]) asphalt.flat(x + s * 1.65 - 0.04, 34, x + s * 1.65 + 0.04, 46, y, mix(col.asphalt, col.yard, 0.45));
  }
  [43, 49, 55].forEach((x, i) => digit(asphalt, i + 1, x + 2.35, 45.4, 1.3, y, col.yard));
  asphalt.flat(39, 47.02, 58, 47.14, y, col.drain);

  return { concrete: concrete.build(), epoxy: epoxy.build(), asphalt: asphalt.build() };
}
