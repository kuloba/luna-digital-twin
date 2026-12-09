/**
 * Barrie GY1: a small indoor vertical-tower grow room, built from the
 * SketchUp model "Barrie-GY1.skp" (Jan 2020 screenshots: plan, two front
 * elevations, a rack elevation and an end view of the mobile carts).
 *
 * Everything here is in INCHES in plan coordinates, the way the drawing is
 * dimensioned: origin at the inside face of the top-left corner of the room,
 * +px to the right along the 24' wall, +py down the plan (away from the doors).
 * The scene converts to metres once (IN) and turns the plan so its top wall
 * sits at the back of the default 3D view.
 *
 * `src` on each number says where it came from:
 *   "dim"   a dimension printed in the drawing
 *   "scale" measured off a drawing against a printed dimension
 *   "inf"   not in the drawings; inferred (and listed in INFERRED below)
 */

export const IN = 0.0254;

/** Feet-inches the way the drawing prints them: 6' 2 1/16". */
export function ftIn(inches: number, sixteenths = 16) {
  const neg = inches < 0;
  let v = Math.abs(inches);
  let ft = Math.floor(v / 12);
  v -= ft * 12;
  let whole = Math.floor(v);
  let frac = Math.round((v - whole) * sixteenths);
  if (frac === sixteenths) {
    whole += 1;
    frac = 0;
  }
  if (whole === 12) {
    ft += 1;
    whole = 0;
  }
  let f = "";
  if (frac) {
    let n = frac,
      d = sixteenths;
    while (n % 2 === 0 && d > 1) {
      n /= 2;
      d /= 2;
    }
    f = ` ${n}/${d}`;
  }
  const s = ft ? `${ft}′ ${whole}${f}″` : `${whole}${f}″`;
  return (neg ? "−" : "") + s;
}

/* ------------------------------------------------------------------ */
/* Room                                                                */
/* ------------------------------------------------------------------ */

export const ROOM = {
  /** Inside width along the doors' wall: 3' 5/8" + 20' 1" + 13' 3" + 20' 1" + 3' 1" (scale, sums to the 24' reference). */
  width: 715,
  /** Inside depth: last frame + a 3' 1" aisle, mirroring the side aisles (inf: the plan is cut off). */
  depth: 620,
  /** Clear height (inf: no section in the set; the LightRack top rail is ~10' 3"). */
  height: 144,
  /** The doors' wall, the orange band in plan (scale ≈ 13"). */
  topWall: 13,
  /** The other walls are single lines in the plan (inf). */
  wall: 6,
};

/** Double door in the top wall, swinging in (scale: 76" opening, two leaves). */
export const DOORS = { x0: 120, x1: 196, height: 84 };

/** The blue segment in the top wall (scale: 143" ≈ 12'). Shown as an overhead door (inf). */
export const OVERHEAD = { x0: 285, x1: 428, height: 120 };

/** Building columns on the room's centreline (scale: 12" square, 25' apart). */
export const COLUMNS: { px: number; py: number }[] = [
  { px: 357.5, py: 192 },
  { px: 357.5, py: 491 },
];
export const COLUMN_SIZE = 12;

/** The grey rectangle in the centre aisle (scale: 2' 6" × 8'). Shown as a work table, 36" high (inf). */
export const TABLE = { x0: 342, x1: 372, y0: 254, y1: 350, height: 36 };

/** The three-bay fixture top left by the door (scale: 71" × 23"). Shown as a sink / fertigation bench, 36" high (inf). */
export const BENCH = { x0: 32, x1: 103, y0: 2, y1: 25, height: 36, bays: 3 };

/* ------------------------------------------------------------------ */
/* Husky shelving (propagation) — front elevations                     */
/* ------------------------------------------------------------------ */

export const HUSKY = {
  /** Three units side by side, aligned with the right-hand LightRack behind them (scale, front elevation). */
  units: 3,
  x0: 437,
  x1: 670,
  /** Against the top wall; the plan prints 2' 6" for the footprint (dim). */
  depth: 30,
  /** Top of the uprights (scale: 6' 5 1/2"). */
  height: 77.5,
  /** Shelf beams above the floor (scale: four levels, ≈19" apart). */
  shelves: [17.8, 36.9, 55.8, 75],
  /** 4' seedling tubes hung under the top three shelves (scale: ≈46½" long). */
  lights: [34.2, 53.6, 72.6],
  lightLength: 48,
  /** Upright section (scale ≈ 5"). */
  upright: 4.5,
};

/* ------------------------------------------------------------------ */
/* ZipRacks: LightRack frames and the mobile A-frame tower carts       */
/* ------------------------------------------------------------------ */

/** One row's run: three carts end to end inside a 20' 1" frame. */
export const CART = {
  /** Cart length (dim: 6' 2 1/16"). */
  length: 74.0625,
  /** Gap between carts in a row (scale ≈ 2½"). */
  gap: 2.5,
  /** Carts per row (dim/scale: three 6' 2 1/16" sections per row, three caster sets per run). */
  perRow: 3,
  /** Towers per cart: four on each face of the A-frame, staggered (scale: 24 towers across a 20' run). */
  towers: 8,
  /** Base width across the casters (scale, end view ≈ 2'). */
  base: 24,
  /** Deck height and caster wheel (scale, end view / front elevation). */
  deck: 14,
  wheel: 5,
};

export const TOWER = {
  /** ZipGrow-style tower face (scale ≈ 4"). */
  size: 4,
  /** Tower foot above the floor (scale: the 7' 9 1/16" dimension starts 21½" up). */
  foot: 21.5,
  /** Hanging length (dim: 7' 9 1/16"). */
  length: 93.0625,
  /** Planted zone on the tower (dim: 6' 3"), starting 9" above the foot. */
  plantZone: 75,
  plantStart: 9,
  /** Plant sites per tower (scale: ≈14 counted on the end view). */
  sites: 14,
  /** A-frame: half-spread of the two faces at the foot and at the top (scale, end view and plan's 15" between faces). */
  spreadFoot: 10,
  spreadTop: 4,
};

export const FRAME = {
  /** LightRack frame length (scale: 241" = 20' 1"). */
  length: 241,
  /** Frame depth (scale: 5' 3"). */
  depth: 63,
  /** Top rail (scale, front elevation ≈ 10' 3"). */
  height: 123,
  /** White frame pipe (inf: 1½"). */
  pipe: 1.6,
  /** ZipGlow vertical lights per long side (inf: one between each pair of tower columns). */
  glowPerSide: 12,
  /** ZipGlow bar length = the 6' 3" planted zone, hung from the top rail (inf). */
  glowLength: 75,
};

/** Row pitch: frame, open cart pair, frame... (scale: frames 10' 8" apart, carts midway). */
export const ROW_PITCH = 64;

/** Left and right runs (dim: 3' 5/8" and 3' 1" side aisles; scale: 13' 3" centre aisle). */
export const RUNS = [
  { side: "L" as const, x0: 36.625, firstTop: 127 },
  { side: "R" as const, x0: ROOM.width - 37 - FRAME.length, firstTop: 136 },
];

/** Rows per run: four frames with three open cart rows between (scale: the plan shows F C F C F C F before it is cut off). */
export const ROWS_PER_RUN = 7;

export type RowKind = "frame" | "open";
export interface RowSpec {
  id: string;
  side: "L" | "R";
  index: number;
  kind: RowKind;
  /** Plan rectangle of the row's footprint (frame outline, or the cart run for open rows). */
  x0: number;
  x1: number;
  /** Centreline of the carts. */
  cy: number;
}

export const ROWS: RowSpec[] = RUNS.flatMap(({ side, x0, firstTop }) =>
  Array.from({ length: ROWS_PER_RUN }, (_, i): RowSpec => {
    const kind: RowKind = i % 2 === 0 ? "frame" : "open";
    const cy = firstTop + FRAME.depth / 2 + i * ROW_PITCH;
    return { id: `${side}${i + 1}`, side, index: i, kind, x0, x1: x0 + FRAME.length, cy };
  }),
);

export const ROW_BY_ID = Object.fromEntries(ROWS.map((r) => [r.id, r])) as Record<string, RowSpec>;

/** Cart start positions along a row (plan x of each cart's left end). */
export function cartXs(row: RowSpec) {
  const run = CART.perRow * CART.length + (CART.perRow - 1) * CART.gap;
  const start = (row.x0 + row.x1) / 2 - run / 2;
  return Array.from({ length: CART.perRow }, (_, i) => start + i * (CART.length + CART.gap));
}

/** Tower foot positions on one cart: x along the row, face −1 / +1 (staggered). */
export function towerSlots(cartX: number) {
  const pitch = CART.length / CART.towers;
  return Array.from({ length: CART.towers }, (_, i) => ({ px: cartX + pitch * (i + 0.5), face: (i % 2 === 0 ? -1 : 1) as -1 | 1 }));
}

export const COUNTS = {
  rows: ROWS.length,
  frames: ROWS.filter((r) => r.kind === "frame").length,
  carts: ROWS.length * CART.perRow,
  towers: ROWS.length * CART.perRow * CART.towers,
  sites: ROWS.length * CART.perRow * CART.towers * TOWER.sites,
  glow: ROWS.filter((r) => r.kind === "frame").length * FRAME.glowPerSide * 2,
  huskyLights: HUSKY.units * HUSKY.lights.length,
};

/** What came straight off the drawing, for the panel's fidelity list. */
export const MEASURED: { label: string; value: string; from: string }[] = [
  { label: "Husky run along the doors' wall", value: "24′ 0″ × 2′ 6″", from: "Plan (printed)" },
  { label: "Cart section", value: ftIn(CART.length), from: "Plan (printed)" },
  { label: "Side aisles", value: `${ftIn(36.625)} · ${ftIn(37)}`, from: "Plan (printed)" },
  { label: "Tower hang (foot to collar)", value: ftIn(TOWER.length), from: "Front elevation (printed)" },
  { label: "Planted zone", value: ftIn(TOWER.plantZone), from: "Rack elevation (printed)" },
  { label: "Tower gap", value: `7 9/16″`, from: "Front elevation (printed)" },
  { label: "LightRack frame", value: `${ftIn(FRAME.length)} × ${ftIn(FRAME.depth)}`, from: "Plan (scaled off 24′)" },
  { label: "Centre aisle", value: ftIn(ROOM.width - 2 * FRAME.length - 36.625 - 37), from: "Plan (scaled)" },
  { label: "Row pitch (frame ↔ cart row)", value: ftIn(ROW_PITCH), from: "Plan (scaled)" },
  { label: "Columns", value: `12″ sq · ${ftIn(COLUMNS[1].py - COLUMNS[0].py)} o.c.`, from: "Plan (scaled)" },
  { label: "Husky shelves", value: `4 levels · ${ftIn(HUSKY.height)} tall`, from: "Front elevation (scaled)" },
  { label: "Towers per row", value: `${CART.perRow * CART.towers} (8 per cart)`, from: "Front elevation (counted)" },
];

/** What had to be inferred, and why. */
export const INFERRED: { label: string; value: string; why: string }[] = [
  { label: "Room depth", value: ftIn(ROOM.depth), why: "The plan is cut off below the 4th frame; mirrored the 3′ 1″ aisle." },
  { label: "Rows per side", value: "4 frames + 3 cart rows", why: "Pattern visible before the cut: frame, carts, frame…" },
  { label: "Ceiling height", value: ftIn(ROOM.height), why: "No section in the set; top rail sits ≈10′ 3″." },
  { label: "ZipGlow lights", value: `${FRAME.glowPerSide} per side per frame`, why: "Tag hidden in every screenshot; one bar between tower columns." },
  { label: "Plumbing routing", value: "Header + drops + gutter", why: "From the rack elevation and the hoses in the end view; tag hidden in plan." },
  { label: "Blue wall segment", value: `${ftIn(OVERHEAD.x1 - OVERHEAD.x0)} overhead door`, why: "Drawn blue in the wall band, no label." },
  { label: "Centre rectangle", value: "Work table, 36″", why: "Grey 2′ 6″ × 8′ box in the aisle, no label." },
  { label: "Bench by the door", value: "Sink / dosing bench", why: "Three-bay box, no label; reservoir telemetry is read here." },
  { label: "Husky width", value: `${ftIn((HUSKY.x1 - HUSKY.x0) / HUSKY.units)} per unit`, why: "Elevation shows three units ≈19′ 5″ in all; plan box is 24′. Kept the elevation." },
  { label: "Plant sites", value: `${TOWER.sites} per tower`, why: "Counted on the end view; the drawings don't print it." },
];
