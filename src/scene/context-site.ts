import { CAMPUS_OUTLINE, campusAt } from "@/sim/layout";
import { area, edgeNormal, grow, hash, Mesher, outline, pairs, type Pt, type RGB, rgb, spans, times, walk } from "./context-geometry";
import { ACCESS, CAR_PARK, type ContextData, COURT, hidesCampus, SegmentGrid, type SiteMap } from "./context-scatter";

/**
 * The built surroundings: the painted ground (parcels, verges, pavements,
 * roads and their markings, rail), the clay buildings with their roofs and
 * doors, the campus fence and hedge, street lights, and the soft shade under
 * all of it. Everything here is static, so it is merged into four meshes.
 */
export type Palette = Record<
  | "parcel" | "lawn" | "mown" | "green" | "greenMown" | "water" | "sheen" | "bank" | "path" | "kerb" | "road" | "minor" | "yard" | "mark" | "ballast" | "sleeper" | "steel"
  | "wall" | "wallLow" | "cap" | "roof" | "seam" | "door" | "frame" | "glass" | "lit" | "plant" | "fan" | "skylight" | "fence" | "hedge" | "pole" | "lamp" | "shadow" | "pool",
  string
>;

/** A parked vehicle or a light: where, which way it points, and a 0-1 number to vary it by. */
export interface Spot {
  x: number;
  z: number;
  ux: number;
  uz: number;
  v: number;
}

const MAJOR = new Set(["motorway", "trunk", "primary", "secondary", "tertiary"]);
/** Where shadows fall per metre of height: the same way as the real ones on the campus (the key light sits at -40, 90, 60). */
export const SHADOW_DIR: Pt = [0.44, -0.67];
/** Fine detail (doors, skylights, sleepers, parking) stops here; past it the haze and the pixel size hide it anyway. */
const DETAIL = 400;
const BLACK: RGB = [0, 0, 0];

/** Ground layers from the bottom up, a few millimetres apart, all of it below the campus slab's top. */
const Y = { parcel: 0.012, lawn: 0.015, mown: 0.018, path: 0.021, verge: 0.024, kerb: 0.027, minor: 0.03, major: 0.033, mark: 0.036 };

const near = (l: Pt[], r: number) => l.some(([x, z]) => Math.hypot(x, z) < r);
function inside(pts: Pt[], x: number, z: number) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if (a[1] > z !== b[1] > z && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}

export function buildSite(d: ContextData, map: SiteMap, pal: Palette) {
  const c = Object.fromEntries(Object.entries(pal).map(([k, v]) => [k, rgb(v)])) as Record<keyof Palette, RGB>;
  const ground = new Mesher();
  const solid = new Mesher();
  const shade = new Mesher(true);
  const cars: Spot[] = [];
  const lorries: Spot[] = [];
  const lamps: Spot[] = [];

  paintGround(d, ground, c);
  const lines = paintRoads(d, ground, c);
  paintRail(d, ground, c);

  const blocks = d.buildings.map((b) => ({ pts: outline(b.p), h: heightOf(b.h, b.p) })).filter((b) => b.pts.length > 2);
  for (const b of blocks) building(b.pts, b.h, map, solid, ground, c, cars, lorries);
  // One flat layer per building, soft at the rim, then a tight contact shade where the walls meet the ground.
  for (const { pts, h } of blocks) {
    const cast = pts.map(([x, z]): Pt => [x + SHADOW_DIR[0] * h, z + SHADOW_DIR[1] * h]);
    const soft = Math.min(1.1, h * 0.2);
    const core = grow(cast, -soft), rim = grow(cast, soft);
    shade.poly(core, 0, BLACK, 0.62);
    shade.band(core, 0, rim, 0, () => [0, 1, 0], BLACK, BLACK, 0.62, 0);
    shade.band(pts, 0.002, grow(pts, 2.6), 0.002, () => [0, 1, 0], BLACK, BLACK, 0.4, 0);
  }
  // The campus sits in the same soft shade, so it belongs to this ground instead of floating on it.
  shade.band(CAMPUS_OUTLINE, 0.002, grow(outline(CAMPUS_OUTLINE.flat()), 4), 0.002, () => [0, 1, 0], BLACK, BLACK, 0.42, 0);

  campusEdge(map, solid, ground, c, cars, lamps);
  streetLights(lines, solid, c, lamps);

  return { ground: ground.build(), solid: solid.build(), shade: shade.build(), cars, lorries, lamps, routes: routes(d) };
}
export type Site = ReturnType<typeof buildSite>;

/** Mapped heights are nearly all one default, so low clay blocks get a storey's worth of variety of their own. */
function heightOf(h: number, p: number[]) {
  const v = hash(Math.round(p[0]), Math.round(p[1]));
  return h > 12 ? h * 0.5 : 4.4 + v * 2.6;
}

/* Ground --------------------------------------------------------------- */

function paintGround(d: ContextData, m: Mesher, c: Record<keyof Palette, RGB>) {
  /** Mown stripes: alternate bands across a shape. */
  const stripes = (pts: Pt[], w: number, y: number, col: RGB) => {
    const zs = pts.map((p) => p[1]);
    for (let z = Math.max(-520, Math.min(...zs)) + w / 2; z < Math.min(520, Math.max(...zs)); z += w * 2)
      for (const [a, b] of spans(pts, z)) if (b - a > 2) m.slab((a + b) / 2, z, 1, 0, b - a, w, y, col);
  };
  for (const p of d.areas.paved) {
    const pts = outline(p);
    // The parcel the campus stands on is its own meadow; the rest are quiet plots.
    if (inside(pts, 0, 0)) {
      m.poly(pts, Y.lawn, c.lawn);
      stripes(pts, 5, Y.mown, c.mown);
    } else m.poly(pts, Y.parcel, c.parcel);
  }
  for (const p of [...d.areas.green, ...d.areas.field]) {
    const pts = outline(p);
    m.poly(pts, Y.lawn, c.green);
    stripes(pts, 9, Y.mown, c.greenMown);
  }
  for (const p of d.areas.water) {
    const pts = outline(p);
    m.poly(grow(pts, 2), Y.path, c.bank);
    m.poly(pts, Y.verge, c.water);
    // The sheen: lighter toward the middle, as sky does on a pond.
    if (Math.abs(area(pts)) > 900) {
      m.poly(grow(pts, -5), Y.kerb, c.sheen);
      m.band(pts, Y.kerb, grow(pts, -5), Y.kerb, () => [0, 1, 0], c.water, c.sheen);
    }
  }
  for (const w of d.water) {
    const l = pairs(w.p);
    m.strip(l, w.w + 3, Y.path, c.bank);
    m.strip(l, w.w, Y.verge, c.water);
    m.strip(l, w.w * 0.35, Y.kerb, c.sheen);
  }
}

function paintRoads(d: ContextData, m: Mesher, c: Record<keyof Palette, RGB>) {
  const lines = d.roads.flatMap((r) => r.lines.map((l) => ({ k: r.k, w: r.w, pts: pairs(l), major: MAJOR.has(r.k) })));
  for (const { k, w, pts, major } of lines) {
    const street = major || k === "residential";
    if (street) {
      // Pavement, a grass verge, then the kerb: nested ribbons, each a layer higher.
      m.strip(pts, w + 7.6, Y.path, c.path);
      m.strip(pts, w + 4.2, Y.verge, c.lawn);
    }
    m.strip(pts, w + (street ? 0.9 : 0.6), Y.kerb, c.kerb);
    m.strip(pts, w, major ? Y.major : Y.minor, major ? c.road : c.minor);
  }
  // Markings stop where another road crosses, so junctions stay clean.
  const others = (k: string) => {
    const g = new SegmentGrid();
    lines.forEach((l) => l.k !== k && g.add(l.pts.flat(), l.w / 2));
    return g;
  };
  const grids = new Map<string, SegmentGrid>();
  for (const { k, w, pts, major } of lines) {
    if (!major && k !== "residential" && k !== "unclassified") continue;
    if (!grids.has(k)) grids.set(k, others(k));
    const cross = grids.get(k)!;
    const row = (off: number, len: number, step: number, wide: number) =>
      walk(pts, step, step * 0.5, (x, z, ux, uz) => {
        const px = x - uz * off, pz = z + ux * off;
        if (Math.hypot(px, pz) < 470 && !cross.near(px, pz, 2.5)) m.slab(px, pz, ux, uz, len, wide, Y.mark, c.mark);
      });
    if (w >= 11) {
      // Two lanes and a turning lane between them.
      for (const s of [-1, 1]) {
        row(s * 1.9, 3, 8, 0.2);
        row(s * (w / 2 - 0.55), 5.02, 5, 0.18);
      }
    } else row(0, 3, 9, 0.2);
  }
  return lines;
}

function paintRail(d: ContextData, m: Mesher, c: Record<keyof Palette, RGB>) {
  for (const l of d.rail) {
    const pts = pairs(l);
    m.strip(pts, 4.2, Y.kerb, c.ballast);
    if (!near(pts, 900)) continue;
    walk(pts, 1.5, 0.5, (x, z, ux, uz) => {
      if (Math.hypot(x, z) < DETAIL) m.slab(x, z, ux, uz, 0.45, 2.6, Y.minor, c.sleeper);
    });
    for (const s of [-0.75, 0.75]) m.strip(pts, 0.16, Y.major, c.steel, s, false);
  }
}

/* Buildings ------------------------------------------------------------ */

function building(pts: Pt[], h: number, map: SiteMap, m: Mesher, g: Mesher, c: Record<keyof Palette, RGB>, cars: Spot[], lorries: Spot[]) {
  const big = Math.abs(area(pts)) > 260;
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cz = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const out = (i: number): [number, number, number] => {
    const [x, z] = edgeNormal(pts, i);
    return [x, 0, z];
  };
  // Walls, a chamfer that catches the light, the coping, and the roof set down inside it.
  const bevel = 0.35, lip = big ? 0.8 : 0.35, sink = big ? 0.75 : 0.3;
  const top = grow(pts, -bevel), rim = grow(pts, -bevel - lip);
  m.band(pts, 0, pts, h - bevel, out, c.wallLow, c.wall);
  m.band(pts, h - bevel, top, h, (i) => { const [x, , z] = out(i); return [x * 0.7, 0.7, z * 0.7]; }, c.cap);
  m.band(top, h, rim, h, () => [0, 1, 0], c.cap);
  m.band(rim, h, rim, h - sink, (i) => { const [x, , z] = out(i); return [-x, 0, -z]; }, c.wall);
  m.poly(rim, h - sink, c.roof);
  if (!big || Math.hypot(cx, cz) > DETAIL + 80) return;
  roof(rim, h - sink, m, c);
  pts.forEach((a, i) => facade(a, pts[(i + 1) % pts.length], edgeNormal(pts, i), h, map, m, g, c, cars, lorries));
}

/** Membrane sheets in slightly different tones with seams between them, a grid of skylights and a few air handlers, all kept inside the parapet. */
function roof(rim: Pt[], y: number, m: Mesher, c: Record<keyof Palette, RGB>) {
  const field = grow(rim, -4);
  const z0 = Math.min(...rim.map((p) => p[1])), z1 = Math.max(...rim.map((p) => p[1]));
  const sheets: [x: number, z: number, w: number][] = [];
  let row = 0;
  for (let z = Math.ceil(z0 / 7) * 7; z < z1; z += 7, row++) {
    for (const [a, b] of spans(rim, z)) m.slab((a + b) / 2, z, 1, 0, b - a, 0.16, y + 0.03, c.seam);
    // Two sheets in five a shade lighter, so a big roof reads as laid work and not one blank slab.
    for (const [a, b] of spans(rim, z + 3.5)) {
      const cut = Math.round((b - a) / 24) || 1, w = (b - a) / cut;
      for (let i = 0; i < cut; i++) if (hash(z, i + Math.round(a), 11) < 0.4) sheets.push([a + w * (i + 0.5), z + 3.5, w]);
    }
    if (row % 2) continue;
    for (const [a, b] of spans(field, z + 3.5)) {
      const n = Math.floor((b - a) / 11);
      if (n < 1) continue;
      const step = (b - a) / n;
      for (let i = 0; i < n; i++) {
        const x = a + step * (i + 0.5), v = hash(x, z, 2);
        if (!inside(field, x - 2, z + 5) || !inside(field, x + 2, z + 2)) continue;
        if (v < 0.1) {
          // An air handler: cabinet, fan deck and a duct dropping into the roof.
          m.box(x, z + 3.5, 1, 0, 3.6, 2.2, y, y + 1.5, c.plant);
          m.box(x + 0.7, z + 3.5, 1, 0, 1.5, 1.5, y + 1.5, y + 1.72, c.plant, c.fan, 0.92);
          m.box(x - 3, z + 3.5, 1, 0, 2.6, 0.9, y, y + 0.8, c.plant);
        } else if (v < 0.8) m.box(x, z + 3.5, 1, 0, 2.6, 1.3, y, y + 0.35, c.cap, c.skylight, 0.86);
      }
    }
  }
  const pale: RGB = [c.roof[0] + (c.cap[0] - c.roof[0]) * 0.16, c.roof[1] + (c.cap[1] - c.roof[1]) * 0.16, c.roof[2] + (c.cap[2] - c.roof[2]) * 0.16];
  // Only where the whole sheet lies inside the walls: a step in the outline would leave it hanging over the edge.
  for (const [x, z, w] of sheets) if ([-3.5, 3.5].every((e) => spans(rim, z + e).some(([a, b]) => x - w / 2 >= a - 0.2 && x + w / 2 <= b + 0.2))) m.slab(x, z, 1, 0, w - 0.1, 6.9, y + 0.015, pale);
  // The main plant stands together on a screened deck near the middle.
  const mid = (z0 + z1) / 2, wide = spans(field, mid).sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0];
  if (!wide || wide[1] - wide[0] < 34 || z1 - z0 < 40) return;
  const cx = wide[0] + (wide[1] - wide[0]) * 0.36;
  for (const [dx, dz, l, w, h] of [[-5, 0, 6, 4.5, 2], [2.5, -1.4, 5, 2, 1.5], [2.5, 1.8, 5, 2, 1.5], [9.5, 0, 5, 4.6, 1.8]]) {
    m.box(cx + dx, mid + dz, 1, 0, l, w, y, y + h, c.plant);
    for (const s of l > 5 ? [-1.5, 1.5] : [0]) m.box(cx + dx + s, mid + dz, 1, 0, 1.6, 1.6, y + h, y + h + 0.2, c.plant, c.fan, 0.92);
  }
  m.box(cx + 21, mid, 1, 0, 18, 0.8, y, y + 0.7, c.plant);
}

/** One wall: loading docks with trailers on some, a band of windows on others, and cars parked along its foot. */
function facade(a: Pt, b: Pt, n: Pt, h: number, map: SiteMap, m: Mesher, g: Mesher, c: Record<keyof Palette, RGB>, cars: Spot[], lorries: Spot[]) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
  if (L < 9 || Math.hypot(mx, mz) > DETAIL) return;
  const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L;
  const v = hash(Math.round(mx), Math.round(mz), 4);
  const panel = (s: number, w: number, y0: number, y1: number, col: RGB, proud?: number) => m.panel(a[0], a[1], ux, uz, n[0], n[1], s, w, y0, y1, col, proud);
  const at = (s: number, off: number): Pt => [a[0] + ux * s + n[0] * off, a[1] + uz * s + n[1] * off];
  // Panel joints, and a reveal line under the parapet.
  for (let s = 8; s < L - 3; s += 8) panel(s, 0.14, 0, h - 0.7, c.seam, 0.03);
  panel(L / 2, L - 0.6, h - 1, h - 0.86, c.seam, 0.04);
  if (L > 42 && v < 0.55) {
    const doors: number[] = [];
    for (let s = 11; s < L - 9; s += 5) if (Math.floor(s / 5) % 8 < 6) doors.push(s);
    for (const s of doors) {
      panel(s, 3.7, 0.9, 4, c.frame, 0.08);
      panel(s, 2.9, 1.2, 3.6, c.door, 0.14);
      const [x, z] = at(s, 7.9);
      if (hash(x, z, 6) < 0.3 && map.free(x, z, 3, 4) && map.free(...at(s, 14), 2, 3)) lorries.push({ x, z, ux: n[0], uz: n[1], v: hash(x, z, 7) });
    }
    // One long canopy over each group of doors.
    for (let i = 0; i < doors.length; i += 6) {
      const s0 = doors[i], s1 = doors[Math.min(i + 5, doors.length - 1)];
      const [x, z] = at((s0 + s1) / 2, 0.7);
      m.box(x, z, ux, uz, s1 - s0 + 4.2, 1.4, Math.min(4.15, h - 1.4), Math.min(4.4, h - 1.15), c.cap);
    }
    return;
  }
  for (let s = 4; s < L - 3; s += 3.4) {
    if (hash(Math.floor(s / 17), mx, 8) < 0.35) continue;
    panel(s, 2.3, h * 0.46, h * 0.46 + 1.05, hash(s, mz, 5) < 0.1 ? c.lit : c.glass);
  }
  // Parking bays against the wall, where the strip in front of it is clear.
  if (L < 30) return;
  for (let s = 6; s < L - 5; s += 2.8) {
    const [x, z] = at(s, 6.5);
    if (Math.floor(s / 2.8) % 14 > 11 || !map.free(x, z, 3.4, 3.2)) continue;
    const [lx, lz] = at(s - 1.4, 6.5);
    g.slab(lx, lz, n[0], n[1], 5, 0.14, Y.mark, c.mark);
    if (hash(x, z, 1) < 0.42) cars.push({ x, z, ux: n[0], uz: n[1], v: hash(x, z, 2) });
  }
}

/* The campus edge ------------------------------------------------------- */

function campusEdge(map: SiteMap, m: Mesher, g: Mesher, c: Record<keyof Palette, RGB>, cars: Spot[], lamps: Spot[]) {
  // Truck court and the road from it to the street.
  const [x0, z0, x1, z1] = COURT;
  const court: Pt[] = [[x0, z0 - 1], [x1, z0 - 1], [x1, z1], [x0, z1]];
  g.poly(grow(outline(court.flat()), 0.4), Y.kerb, c.kerb);
  g.strip(ACCESS, 7.8, Y.kerb, c.kerb);
  g.poly(court, Y.minor, c.yard);
  g.strip(ACCESS, 7, Y.minor, c.yard);
  walk(ACCESS, 7, 6, (x, z, ux, uz) => g.slab(x, z, ux, uz, 2.6, 0.18, Y.mark, c.mark));
  // The dock lanes carry on into the court.
  for (const x of [40, 46, 52, 58]) g.slab(x, 53.5, 0, 1, 9, 0.16, Y.mark, c.mark);

  // Staff car park off the east drive: two double rows with an aisle each side.
  const [px0, pz0, px1, pz1] = CAR_PARK;
  const lot: Pt[] = [[px0, pz0], [px1, pz0], [px1, pz1], [px0, pz1]];
  g.poly(grow(lot, 0.4), Y.kerb, c.kerb);
  g.poly(lot, Y.minor, c.yard);
  g.strip([[92, -6], [92, 4]], 7, Y.minor, c.yard, 0, false);
  for (const [z, dir] of [[8.5, 1], [13.8, -1], [25.5, 1], [30.8, -1]])
    for (let x = px0 + 5; x <= px1 - 5; x += 2.75) {
      g.slab(x - 1.37, z, 0, 1, 5, 0.14, Y.mark, c.mark);
      if (hash(x, z, 1) < 0.62) cars.push({ x, z, ux: 0, uz: hash(x, z, 3) < 0.8 ? dir : -dir, v: hash(x, z, 2) });
    }
  for (const z of [11.15, 28.15]) for (const x of [px0 + 2, px1 - 2]) m.box(x, z, 1, 0, 2, 10, 0, 0.18, c.kerb, c.greenMown);

  // A mesh fence just off the slab with a clipped hedge outside it, open wherever a road passes through.
  const slab = outline(CAMPUS_OUTLINE.flat());
  const open = (x: number, z: number) => map.roads.near(x, z, 1) || (z > z0 - 1 && x > x0 - 2.5 && x < x1 + 2.5) || campusAt(x, z);
  const run = (off: number, step: number, visit: (x: number, z: number, ux: number, uz: number) => void) => {
    const r = grow(slab, off);
    walk([...r, r[0]], step, step / 2, (x, z, ux, uz) => !open(x, z) && visit(x, z, ux, uz));
  };
  run(2.2, 3, (x, z, ux, uz) => {
    m.box(x - ux * 1.5, z - uz * 1.5, ux, uz, 0.12, 0.12, 0, 1.35, c.fence);
    m.box(x, z, ux, uz, 3, 0.07, 1.2, 1.28, c.fence);
    m.box(x, z, ux, uz, 3, 0.05, 0.3, 0.36, c.fence);
  });
  run(3.6, 2.4, (x, z, ux, uz) => {
    const k = 0.88 + 0.24 * hash(x, z);
    m.box(x, z, ux, uz, 2.42, 1.1, 0, 0.85 + 0.1 * hash(x, z, 1), times(c.hedge, k * 0.8), times(c.hedge, k * 1.12), 0.96);
  });
  // Gate posts and a raised arm at the court.
  for (const s of [-1, 1]) m.box(62, 71 + s * 4.6, 1, 0, 0.6, 0.6, 0, 1.9, c.cap);
  m.box(62, 75.2, 0, 1, 0.16, 0.12, 1.4, 6.2, c.cap);

  for (const x of [74, 92, 110]) lamps.push({ x, z: 19.6, ux: 0, uz: 1, v: 0 });
  walk(ACCESS, 24, 16, (x, z, ux, uz) => lamps.push({ x: x + uz * 5, z: z - ux * 5, ux: -uz, uz: ux, v: 0 }));
}

/** Slim columns with an arm over the road, on alternate sides, skipped where one would stand in front of the campus. */
function streetLights(lines: ReturnType<typeof paintRoads>, m: Mesher, c: Record<keyof Palette, RGB>, lamps: Spot[]) {
  for (const { pts, w, major } of lines) {
    if (!major) continue;
    let k = 0;
    walk(pts, 27, 11, (x, z, ux, uz) => {
      const s = k++ % 2 ? 1 : -1, off = w / 2 + 1.2;
      const px = x - uz * off * s, pz = z + ux * off * s;
      if (Math.hypot(px, pz) < 330) lamps.push({ x: px, z: pz, ux: uz * s, uz: -ux * s, v: 0 });
    });
  }
  const free = lamps.filter((l) => !hidesCampus(l.x, l.z, 6));
  lamps.length = 0;
  lamps.push(...free);
  for (const l of lamps) {
    m.box(l.x, l.z, l.ux, l.uz, 0.2, 0.2, 0, 6.4, c.pole, c.pole, 0.6);
    m.box(l.x + l.ux, l.z + l.uz, l.ux, l.uz, 2.1, 0.12, 6.3, 6.42, c.pole);
    m.box(l.x + l.ux * 2, l.z + l.uz * 2, l.ux, l.uz, 0.9, 0.36, 6.2, 6.34, c.lamp, c.pole);
  }
}

/* Traffic --------------------------------------------------------------- */

/** The main roads joined end to end into long routes, so traffic does not vanish at every mapped break. */
function routes(d: ContextData) {
  const out: { pts: Pt[]; w: number }[] = [];
  for (const r of d.roads) {
    if (!MAJOR.has(r.k)) continue;
    const left = r.lines.map(pairs);
    while (left.length) {
      let pts = left.pop()!;
      for (let grew = true; grew; ) {
        grew = false;
        for (let i = 0; i < left.length; i++) {
          const o = left[i], meets = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 2;
          const e = pts[pts.length - 1], s = pts[0];
          if (meets(e, o[0])) pts = [...pts, ...o.slice(1)];
          else if (meets(e, o[o.length - 1])) pts = [...pts, ...o.slice(0, -1).reverse()];
          else if (meets(s, o[o.length - 1])) pts = [...o.slice(0, -1), ...pts];
          else if (meets(s, o[0])) pts = [...o.slice(1).reverse(), ...pts];
          else continue;
          left.splice(i, 1);
          grew = true;
          break;
        }
      }
      if (near(pts, 330)) out.push({ pts, w: r.w });
    }
  }
  return out;
}
