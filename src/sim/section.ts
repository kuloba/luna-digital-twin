import { COLD_ROOMS, CAMPUS_OUTLINE, COMPARTMENTS, TOWER_ROWS, TRUCK_YARD, ZONES } from "./layout";
import { rowX, ROWS_PER_COMPARTMENT } from "./cv";

/**
 * Side views as slices: seen from the side, the campus is cut by an upright
 * plane facing the viewer, and everything in front of it is left out. This is
 * the plan geometry behind that, shared by the camera and the slice map.
 *
 * Two axes, both in metres on the ground: `d` is how far in from the campus
 * edge nearest the viewer, `u` is across the view, growing to the right.
 */

type Rect = readonly [number, number, number, number];

export interface Axes {
  /** Into the view (x, z), a unit vector. */
  f: [number, number];
  /** To the right across the view. */
  r: [number, number];
  /** Where the campus starts along f, how deep it is, and its extent across. */
  front: number;
  depth: number;
  u0: number;
  u1: number;
}

/** The axes of a level view from a camera heading (radians, as the camera rig uses it). */
export function axesFor(azimuth: number): Axes {
  const f: [number, number] = [-Math.sin(azimuth), -Math.cos(azimuth)];
  const r: [number, number] = [-f[1], f[0]];
  const ds = CAMPUS_OUTLINE.map(([x, z]) => x * f[0] + z * f[1]);
  const us = CAMPUS_OUTLINE.map(([x, z]) => x * r[0] + z * r[1]);
  const front = Math.min(...ds);
  return { f, r, front, depth: Math.max(...ds) - front, u0: Math.min(...us), u1: Math.max(...us) };
}

/** A ground point as [across, in]. */
export const toSlice = (a: Axes, x: number, z: number): [number, number] => [x * a.r[0] + z * a.r[1], x * a.f[0] + z * a.f[1] - a.front];

export interface Space {
  id: string;
  name: string;
  /** What fits on the map. */
  tag: string;
  bounds: Rect;
}

const TAGS: Record<string, string> = { PROP: "Prop", HARV: "Harvest", QA: "Lab", PACK: "Pack", UTIL: "Tanks" };

/** Every space a slice can open onto. */
export const SPACES: Space[] = [
  ...ZONES.filter((z) => z.id !== "GH" && z.id !== "COLD").map((z) => ({ id: z.id, name: z.short, tag: TAGS[z.id] ?? z.id, bounds: z.bounds })),
  ...COMPARTMENTS.map((c) => ({ id: c.id, name: `Glasshouse ${c.id}`, tag: c.id, bounds: c.bounds })),
  ...COLD_ROOMS.map((c) => ({ id: c.id, name: c.name, tag: c.id, bounds: c.bounds })),
  { id: "DISPATCH", name: "Dispatch", tag: "Dispatch", bounds: [39, 4, 58, 32] },
  { id: "TRUCKS", name: "Truck yard", tag: "Trucks", bounds: TRUCK_YARD },
];

/** Crop rows and tower rows run north to south, so from the east or west each one is a slice of its own. */
const LINES = [
  ...COMPARTMENTS.flatMap((c) => Array.from({ length: ROWS_PER_COMPARTMENT }, (_, i) => ({ space: c.id, name: `Row ${String(i + 1).padStart(2, "0")}`, x: rowX(c.bounds[0], i), half: 0.75 }))),
  ...TOWER_ROWS.map((t) => ({ space: t.room as string, name: `Tower row ${t.row}`, x: t.x, half: 1 })),
];

/** Wider than this on screen (m), rows are too small to stop at one by one. */
const ROW_WIDTH = 70;
/** Just past the wall, so a room is seen from inside it. */
const INSIDE = 0.4;

/** Where the line of sight at `u` enters and leaves a rectangle, or null if it misses. */
function through(a: Axes, [x0, z0, x1, z1]: Rect, u: number): [number, number] | null {
  let near = -Infinity, far = Infinity;
  for (const [o, dir, lo, hi] of [
    [u * a.r[0], a.f[0], x0, x1],
    [u * a.r[1], a.f[1], z0, z1],
  ]) {
    if (Math.abs(dir) < 1e-6) {
      if (o < lo || o > hi) return null;
      continue;
    }
    const p = (lo - o) / dir, q = (hi - o) / dir;
    near = Math.max(near, Math.min(p, q));
    far = Math.min(far, Math.max(p, q));
  }
  return near < far ? [near - a.front, far - a.front] : null;
}

const linesIn = (a: Axes, space: string, width: number) =>
  width > ROW_WIDTH || Math.abs(a.f[0]) < 0.97 ? [] : LINES.filter((l) => l.space === space).map((l) => ({ ...l, d: l.x * a.f[0] - a.front - l.half }));

/** The depths worth stopping at, front to back: each room from just inside it, and each row when zoomed in. */
export function stopsAt(a: Axes, u: number, width: number): number[] {
  const all: number[] = [];
  for (const s of SPACES) {
    const hit = through(a, s.bounds, u);
    if (!hit) continue;
    all.push(hit[0] + INSIDE);
    for (const l of linesIn(a, s.id, width)) if (l.d > hit[0] + INSIDE && l.d < hit[1]) all.push(l.d);
  }
  const out = [0];
  for (const d of all.sort((p, q) => p - q)) if (d - out[out.length - 1] > 0.8) out.push(d);
  return out;
}

/** What the slice opens onto in the middle of the view: the room, and the row right behind the cut. */
export function facing(a: Axes, u: number, d: number, width: number): { space: Space; row?: string } | undefined {
  let best: { space: Space; d: number } | undefined;
  for (const space of SPACES) {
    const hit = through(a, space.bounds, u);
    if (!hit || hit[1] < d + 0.5) continue;
    const from = Math.max(hit[0], d);
    if (!best || from < best.d) best = { space, d: from };
  }
  if (!best) return undefined;
  const row = linesIn(a, best.space.id, width).filter((l) => l.d + l.half > d).sort((p, q) => p.d - q.d)[0];
  return { space: best.space, row: row && row.d < d + 2 ? row.name : undefined };
}

const SIDES = ["north", "north-west", "west", "south-west", "south", "south-east", "east", "north-east"];
/** The side of the campus a heading looks from. */
export const sideOf = (azimuth: number) => SIDES[((Math.round(azimuth / (Math.PI / 4)) % 8) + 8) % 8];
