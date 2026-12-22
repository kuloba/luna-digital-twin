import { mix } from "@/lib/skins";
import { C, isDark } from "@/lib/theme";
import { BENCH, CART, cartXs, COLUMN_SIZE, COLUMNS, DOORS, FRAME, HUSKY, OVERHEAD, ROOM, ROWS, RUNS, TABLE, TOWER, towerSlots } from "@/barrie/spec";
import { Cards, curve, Kit, type V3 } from "./barrie-kit";

/**
 * The parts of the Barrie room, in the drawing's inches. Overall sizes come
 * from src/barrie/spec.ts; what is added here is how such a thing is made:
 * profiles, caps, brackets, fittings, casters.
 */

/** Water lines and headers run at this height. */
export const HEADER = 119;
/** Centre of the lamp line from a frame row's centreline. */
export const LAMP_OFF = FRAME.depth / 2 - 5;
export const TOWER_TILT = Math.atan2(TOWER.spreadFoot - TOWER.spreadTop, TOWER.length);

/** The room's colours, pulled toward the skin on screen. Read at mount. */
export function palette() {
  const dark = isDark();
  const to = (hex: string, k: number) => (dark ? mix(hex, C.wall, k) : hex);
  return {
    wall: dark ? mix(C.wall, "#ffffff", 0.52) : mix(C.wall, "#d9dcdf", 0.35),
    cut: dark ? mix(C.wall, "#ffffff", 0.86) : mix(C.wall, "#ffffff", 0.5),
    core: dark ? mix(C.wall, "#ffffff", 0.6) : mix(C.wallEdge, "#ffffff", 0.55),
    floor: dark ? mix(C.campus, "#ffffff", 0.43) : mix(C.slabEdge, "#ffffff", 0.5),
    joint: dark ? mix(C.campus, "#ffffff", 0.3) : mix(C.slabEdge, "#ffffff", 0.12),
    lane: dark ? mix(C.campus, "#ffffff", 0.72) : mix(C.slabEdge, "#ffffff", 0.86),
    slab: dark ? mix(C.slab, "#ffffff", 0.32) : mix(C.slabEdge, "#ffffff", 0.3),
    concrete: dark ? mix(C.campus, "#ebe5de", 0.62) : "#c9c2ba",
    white: to("#f6f7f7", 0.4),
    offwhite: to("#dfe2e4", 0.4),
    steel: to("#c6cbd0", 0.16),
    zinc: to("#9aa1a8", 0.22),
    husky: dark ? "#34373c" : "#33363b",
    huskyBeam: dark ? "#3f4349" : "#3d4147",
    deck: to("#a98f6c", 0.3),
    black: "#17191c",
    rubber: "#1d1f22",
    media: "#22262a",
    water: dark ? "#2b8db5" : "#2a9cc9",
    overhead: to("#8795ad", 0.4),
    door: to("#c0a072", 0.3),
    glass: "#1a222b",
    cardboard: to("#b98f61", 0.36),
    tape: to("#d0b48d", 0.36),
  };
}
type Pal = ReturnType<typeof palette>;

/* ------------------------------------------------------------------ */
/* Tower cart (42 of them)                                             */
/* ------------------------------------------------------------------ */

/** One growing tower, foot at the origin, open slot facing +z: a rounded channel with returned lips, dark media behind the slot, collars at both ends. */
function tower(k: Kit, p: Pal) {
  const s = TOWER.size / 2, c = 0.5, lip = 0.62, L = TOWER.length;
  const out: [number, number][] = [[lip, s], [s - c, s], [s, s - c], [s, -s + c], [s - c, -s], [-s + c, -s], [-s, -s + c], [-s, s - c], [-s + c, s], [-lip, s]];
  const face: V3[] = [[0, 0, 1], [0, 0, 1], [1, 0, 0], [1, 0, 0], [0, 0, -1], [0, 0, -1], [-1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, 1]];
  k.mat(p.white, 0.36);
  for (let i = 0; i < out.length - 1; i++) {
    const [a, b] = [out[i], out[i + 1]];
    k.quad([a[0], 0, a[1]], [b[0], 0, b[1]], [b[0], L, b[1]], [a[0], L, a[1]], face[i], face[i + 1], face[i + 1], face[i]);
  }
  k.mat(p.offwhite, 0.5);
  k.quad([lip, 0, s], [lip, 0, s - 0.9], [lip, L, s - 0.9], [lip, L, s], [-1, 0, 0]);
  k.quad([-lip, 0, s], [-lip, 0, s - 0.9], [-lip, L, s - 0.9], [-lip, L, s], [1, 0, 0]);
  k.mat(p.media, 0.95).front(-lip, lip, 0, L, s - 0.9);
  // Clips that hold the slot closed on the media.
  k.mat(p.offwhite, 0.4);
  for (let i = 0; i < 4; i++) {
    const y = TOWER.plantStart + 8.6 + i * 17.3;
    k.front(-1.5, 1.5, y, y + 0.8, s + 0.12);
    k.quad([-1.5, y + 0.8, s], [1.5, y + 0.8, s], [1.5, y + 0.8, s + 0.12], [-1.5, y + 0.8, s + 0.12], [0, 1, 0]);
  }
  k.mat(p.white, 0.4).box(-2.55, 2.55, 0, 4.2, -2.55, 2.55);
  k.box(-2.5, 2.5, L - 4.4, L + 0.2, -2.5, 2.5, 0.4);
  k.mat(p.zinc, 0.5).box(-2.6, 2.6, L - 5.1, L - 4.4, -2.6, 2.6);
}

function caster(k: Kit, p: Pal, x: number, z: number, brake: number) {
  const r = CART.wheel / 2;
  k.mat(p.rubber, 0.85).cyl([x, r, z - 0.75], [x, r, z + 0.75], r, 10);
  k.mat(p.offwhite, 0.4).cyl([x, r, z - 0.82], [x, r, z + 0.82], r * 0.5, 6);
  k.mat(p.zinc, 0.38, 0.75);
  for (const s of [-1, 1]) k.box(x - 0.7, x + 0.7, r - 0.5, CART.wheel + 1.1, z + s * 1.05 - 0.1, z + s * 1.05 + 0.1);
  k.box(x - 1.5, x + 1.5, CART.wheel + 1.1, CART.wheel + 1.7, z - 1.5, z + 1.5);
  k.cyl([x, CART.wheel + 1.7, z], [x, CART.deck - 5.6, z], 0.6, 6, false);
  // Brake pedal on the aisle casters.
  if (brake) k.mat(p.black, 0.6).box(x + brake * 1.1, x + brake * 3.6, CART.wheel + 0.2, CART.wheel + 0.7, z - 0.9, z + 0.9);
}

/** The whole mobile A-frame: casters, base, gutters, frame, eight towers and their feed hoses. Origin on the floor at the cart's centre. */
export function cartGeometry(p: Pal) {
  const k = new Kit();
  const L = CART.length / 2, W = CART.base / 2, top = TOWER.foot + TOWER.length + 2;
  for (const x of [-1, 1]) for (const z of [-1, 1]) caster(k, p, x * (L - 3), z * (W - 3), z > 0 ? -x : 0);
  // Base: two rails high, as in the end view, with cross members.
  k.mat(p.white, 0.38);
  for (const z of [-W + 0.8, W - 0.8]) {
    k.box(-L, L, CART.deck - 0.8, CART.deck + 0.8, z - 0.8, z + 0.8, 0.25);
    k.box(-L + 1, L - 1, CART.deck - 5.6, CART.deck - 4.3, z - 0.65, z + 0.65);
  }
  for (const x of [-L + 0.8, 0, L - 0.8]) {
    k.box(x - 0.75, x + 0.75, CART.deck - 0.7, CART.deck + 0.7, -W + 1.6, W - 1.6);
    for (const z of [-W + 0.8, W - 0.8]) k.box(x - 0.6, x + 0.6, CART.deck - 4.4, CART.deck - 0.8, z - 0.5, z + 0.5);
  }
  for (const x of [-L + 3, L - 3]) k.box(x - 0.9, x + 0.9, CART.deck - 5.5, CART.deck - 4.4, -W + 1.2, W - 1.2);
  // Catch gutters under each face: a white trough with end caps, drained to the return below.
  for (const f of [-1, 1]) {
    const z = f * TOWER.spreadFoot;
    k.mat(p.white, 0.34).box(-L + 1, L - 1, TOWER.foot - 5.5, TOWER.foot - 0.3, z - 2.7, z + 2.7, 0.45);
    k.mat(p.offwhite, 0.45);
    for (const x of [-L + 0.8, L - 0.8]) k.box(x - 0.45, x + 0.45, TOWER.foot - 5.8, TOWER.foot, z - 3, z + 3);
    k.tube([[L - 6, TOWER.foot - 5.4, z], [L - 6, TOWER.foot - 8.5, z], [L - 6, CART.deck - 3, z * 0.7], [L - 6, CART.deck - 3, 0]], 0.7, 6);
  }
  // A-frame ends, centre post and ridge.
  k.mat(p.white, 0.38);
  for (const x of [-L + 1, L - 1]) {
    for (const f of [-1, 1]) {
      k.cyl([x, CART.deck, f * (W - 1.5)], [x, top, f * TOWER.spreadTop * 0.5], 0.8, 6, false);
      k.box(x - 1.1, x + 1.1, CART.deck + 0.8, CART.deck + 3.4, f * (W - 1.6) - 1.1, f * (W - 1.6) + 1.1);
    }
    k.cyl([x, CART.deck, 0], [x, top, 0], 0.8, 6, false);
    k.cyl([x, 62, -6.4], [x, 62, 6.4], 0.6, 6, false);
  }
  k.cyl([-L + 1, top, 0], [L - 1, top, 0], 0.9, 6);
  k.mat(p.offwhite, 0.45);
  for (const x of [-L + 1, L - 1]) k.box(x - 1.2, x + 1.2, top - 1.5, top + 1.3, -2.8, 2.8, 0.35);
  // Push handle on the aisle end.
  k.mat(p.black, 0.55).tube([[L - 0.4, 34, -5.2], [L + 1.9, 34, -5.2], [L + 2.4, 35, -5.2], [L + 2.4, 47, -5.2], [L + 1.9, 48, -5.2], [L - 0.4, 48, -5.2]], 0.5, 5);
  for (const t of towerSlots(-L)) {
    k.at(t.px, TOWER.foot, t.face * TOWER.spreadFoot, t.face > 0 ? 0 : Math.PI, -TOWER_TILT, () => tower(k, p));
    // Feed: a barb on the header, and a black hose over into the tower's collar.
    const z = t.face * TOWER.spreadTop, y = TOWER.foot + TOWER.length;
    k.mat(p.black, 0.6).tube(curve([t.px, HEADER, t.face * 0.7], [t.px, HEADER + 2.6, t.face * 3], [t.px, y + 5.5, z + t.face * 0.6], [t.px, y, z], 5), 0.36, 4);
  }
  return k.geometry();
}

/* ------------------------------------------------------------------ */
/* LightRack frame (8 of them)                                         */
/* ------------------------------------------------------------------ */

/** Pipe frame, light bars with their cooling loop, drivers and wiring. Origin on the floor at the row's centre. */
export function frameGeometry(p: Pal) {
  const k = new Kit(), led = new Cards(), halo = new Cards();
  const L = FRAME.length / 2, D = FRAME.depth / 2, H = FRAME.height, r = FRAME.pipe / 2;
  const y0 = TOWER.foot + TOWER.plantStart, y1 = y0 + FRAME.glowLength;
  for (const x of [-L, L]) {
    k.mat(p.white, 0.36);
    for (const z of [-D, D]) {
      k.cyl([x, 0.4, z], [x, H, z], r, 8, false);
      // Corner elbow with its three sockets, and the L plate at the foot.
      const sx = -Math.sign(x), sz = -Math.sign(z);
      k.box(x - 1.15, x + 1.15, H - 6, H + 1.15, z - 1.15, z + 1.15, 0.3);
      k.box(x + sx, x + sx * 6, H - 1.1, H + 1.1, z - 1.1, z + 1.1, 0.25);
      k.box(x - 1.1, x + 1.1, H - 1.1, H + 1.1, z + sz, z + sz * 6, 0.25);
      k.mat(p.zinc, 0.45, 0.6).box(x - 2.4, x + 2.4, 0.3, 0.8, z - 2.4, z + 2.4);
      k.mat(p.white, 0.36).box(x - 1.15, x + 1.15, 0.8, 5, z - 1.15, z + 1.15, 0.25);
    }
    k.cyl([x, H, -D], [x, H, D], r, 8, false);
    k.cyl([x, 1.6, -D], [x, 1.6, D], r * 0.85, 6, false);
  }
  for (const s of [-1, 1] as const) {
    const z = s * D, lz = s * LAMP_OFF;
    k.mat(p.white, 0.36).cyl([-L, H, z], [L, H, z], r, 8, false);
    k.cyl([-L, H - 3, z], [L, H - 3, z], r * 0.75, 6, false);
    for (const x of [-L / 2, 0, L / 2]) k.box(x - 1.6, x + 1.6, H - 4, H + 1.1, z - 1.05, z + 1.05, 0.25);
    // Cooling loop: header above, header below, a drop through every bar.
    const yt = y1 + 8.5, yb = y0 - 5.5;
    const first = -L + FRAME.length / FRAME.glowPerSide / 2, last = -first;
    k.mat(p.water, 0.3);
    k.cyl([first, yt, lz], [last, yt, lz], 0.62, 7, false);
    k.cyl([first, yb, lz], [last, yb, lz], 0.62, 7, false);
    for (let i = 0; i < FRAME.glowPerSide; i++) {
      const x = first + (FRAME.length / FRAME.glowPerSide) * i;
      k.mat(p.water, 0.3).cyl([x, y1, lz], [x, yt, lz], 0.5, 6, false);
      k.cyl([x, yb, lz], [x, y0, lz], 0.5, 6, false);
      // White tees (elbows at the ends) and black couplings.
      k.mat(p.white, 0.36);
      const a = i === 0 ? 0 : 1.7, b = i === FRAME.glowPerSide - 1 ? 0 : 1.7;
      for (const [y, d] of [[yt, -1], [yb, 1]] as const) {
        k.cyl([x - a - 0.4, y, lz], [x + b + 0.4, y, lz], 0.95, 6);
        k.cyl([x, y, lz], [x, y + d * 2, lz], 0.9, 6, false);
      }
      k.mat(p.black, 0.5).cyl([x, y1 + 1.4, lz], [x, y1 + 3.6, lz], 0.95, 6, false);
      k.cyl([x, y0 - 3, lz], [x, y0 - 1, lz], 0.95, 6, false);
      // The bar: black extrusion, aluminium spine down both sides, end caps, two module joints.
      k.mat("#202327", 0.42, 0.35).box(x - 1.7, x + 1.7, y0, y1, lz - 0.75, lz + 0.75, 0.2);
      k.mat(p.zinc, 0.35, 0.8);
      for (const e of [-1, 1]) k.box(x + e * 1.7, x + e * 1.95, y0 + 1, y1 - 1, lz - 0.45, lz + 0.45);
      k.mat(p.black, 0.5).box(x - 2, x + 2, y1 - 1.2, y1 + 0.5, lz - 1, lz + 1);
      k.box(x - 2, x + 2, y0 - 0.5, y0 + 1.2, lz - 1, lz + 1);
      for (const t of [1 / 3, 2 / 3]) k.box(x - 1.95, x + 1.95, y0 + FRAME.glowLength * t - 0.5, y0 + FRAME.glowLength * t + 0.5, lz - 0.95, lz + 0.95);
      // Hanger wires and the lead up to the wireway.
      k.mat(p.steel, 0.4, 0.6);
      for (const e of [-1.5, 1.5]) k.cyl([x + e, y1, lz], [x + e * 0.6, H - 3, z], 0.09, 3, false);
      k.mat(p.black, 0.6).tube(curve([x + 1.2, y1, lz + s * 0.5], [x + 3.6, y1 + 5, lz + s * 1.6], [x + 3.4, H - 5, lz + s * 2.4], [x + 2, H - 2.6, z - s * 0.6], 5), 0.2, 3);
      for (const o of [-1, 1] as const) led.add(x - 1.25, x + 1.25, y0 + 1.3, y1 - 1.3, lz + o * 0.8, o, 1.25, 0, FRAME.glowLength - 2.6);
      // Through the bar's middle, so the bar itself stays crisp in front of it.
      halo.add(x - 9, x + 9, y0 - 6, y1 + 6, lz, 1, 1, -1, 1);
    }
    // Drivers clipped under the top rail, one for every three bars.
    k.mat(p.zinc, 0.5, 0.4);
    for (let i = 0; i < 4; i++) {
      const x = -L + (FRAME.length / 4) * (i + 0.5);
      k.box(x - 6, x + 6, H - 6.4, H - 4, z - s * 1.4, z + s * 1.4, 0.3);
    }
  }
  // Feed and return of the two loops, across the end.
  k.mat(p.water, 0.3).cyl([-L + 10, y1 + 8.5, -LAMP_OFF], [-L + 10, y1 + 8.5, LAMP_OFF], 0.62, 7, false);
  k.cyl([-L + 10, y1 + 8.5, 0], [-L + 10, HEADER, 0], 0.62, 7, false);
  return { body: k.geometry(), led: led.geometry(), halo: halo.geometry() };
}

/* ------------------------------------------------------------------ */
/* Seedling tray (54 of them)                                          */
/* ------------------------------------------------------------------ */

const hash = (n: number) => {
  const s = Math.sin(n * 91.7 + 17.3) * 43758.5453;
  return s - Math.floor(s);
};

/** A 1020 tray (21 x 11 in) of plugs with their first leaves. Uses the leaf material, so blades shade from both sides. */
export function trayGeometry() {
  const k = new Kit();
  k.mat("#1e2124").box(-10.5, 10.5, 0, 2.2, -5.5, 5.5, 0.25);
  k.mat("#2b2119").flat(-10, 10, 2.24, -5, 5);
  const nx = 10, nz = 5;
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < nz; j++) {
      const id = i * nz + j;
      const x = -9 + (18 / (nx - 1)) * i + (hash(id) - 0.5) * 0.7, z = -4 + (8 / (nz - 1)) * j + (hash(id + 50) - 0.5) * 0.7;
      const h = 1.5 + hash(id + 9) * 0.9, turn = hash(id + 3) * Math.PI;
      for (let l = 0; l < 4; l++) {
        const a = turn + (l * Math.PI) / 2, r = (l % 2 ? 1.15 : 1.45) * (0.85 + 0.3 * hash(id + l * 7));
        const c = Math.cos(a), s = Math.sin(a), up = l % 2 ? 0.75 : 0.35;
        const tip: V3 = [x + c * r, 2.2 + h + up, z + s * r];
        const mid = (o: number): V3 => [x + c * r * 0.55 - s * o, 2.2 + h * 0.85 + up * 0.75, z + s * r * 0.55 + c * o];
        k.mat(l % 2 ? "#a8d77c" : "#7dbb58");
        k.quad([x, 2.2 + h * 0.4, z], mid(0.52), tip, mid(-0.52), [c * 0.35, 0.93, s * 0.35]);
      }
    }
  return k.geometry();
}

/* ------------------------------------------------------------------ */
/* The room itself                                                     */
/* ------------------------------------------------------------------ */

/** Trays of seedlings on the lit shelves: plan x, height, plan y. */
export const TRAYS: V3[] = (() => {
  const out: V3[] = [];
  const uw = (HUSKY.x1 - HUSKY.x0) / HUSKY.units, u = HUSKY.upright, step = (uw - 2 * u - 4) / 3;
  for (let n = 0; n < HUSKY.units; n++)
    for (const h of HUSKY.shelves.slice(0, 3))
      for (let a = 0; a < 3; a++) for (let b = 0; b < 2; b++) out.push([HUSKY.x0 + n * uw + u + 2 + (a + 0.5) * step, h + 1.7, 9 + b * 12]);
  return out;
})();

export function roomGeometry(p: Pal) {
  const k = new Kit(true), floor = new Kit(true), walls = new Kit(true), concrete = new Kit(true), card = new Kit(true), led = new Cards();
  const W = ROOM.width, D = ROOM.depth, H = ROOM.height, t = ROOM.wall, tt = ROOM.topWall;

  /* Floor: epoxy on a thicker slab, saw-cut joints on the column grid, a trench drain down each side aisle, lane lines along the centre aisle. */
  concrete.mat(p.slab).box(-t - 18, W + t + 18, -4.5, -0.05, -tt - 18, D + t + 18, 0.5);
  floor.mat(p.floor).box(0, W, 0, 0.3, 0, D);
  floor.mat(p.joint);
  for (const x of [COLUMNS[0].px]) floor.flat(x - 0.2, x + 0.2, 0.34, 0, D);
  for (const c of COLUMNS) floor.flat(0, W, 0.34, c.py - 0.2, c.py + 0.2);
  floor.mat(p.lane);
  for (const x of [RUNS[0].x0 + FRAME.length + 9, RUNS[1].x0 - 9]) floor.flat(x - 0.8, x + 0.8, 0.36, 118, D - 30);
  for (const x of [20, W - 20]) {
    k.mat(p.black, 0.9).flat(x - 3, x + 3, 0.36, 110, D - 18);
    k.mat(p.steel, 0.35, 0.8);
    for (const s of [-3.2, 3.2]) k.flat(x + s - 0.4, x + s + 0.4, 0.5, 109, D - 17);
    for (let z = 111; z < D - 18; z += 2.6) k.flat(x - 2.9, x + 2.9, 0.46, z, z + 1.3);
  }

  /* Walls: insulated panel, cut through at the top so the skins and the core show. */
  const cut = (x0: number, x1: number, z0: number, z1: number, y: number) => {
    const along = x1 - x0 > z1 - z0, skin = 1.1;
    k.mat(p.core, 0.9).box(x0, x1, y - 0.4, y, z0, z1);
    k.mat(p.cut, 0.5);
    for (const e of [0, 1])
      if (along) k.box(x0, x1, y - 0.4, y + 0.5, e ? z1 - skin : z0, e ? z1 : z0 + skin);
      else k.box(e ? x1 - skin : x0, e ? x1 : x0 + skin, y - 0.4, y + 0.5, z0, z1);
  };
  const wall = (x0: number, x1: number, z0: number, z1: number, y0: number, y1: number) => {
    walls.mat(p.wall).box(x0, x1, y0, y1 - 0.4, z0, z1);
  };
  wall(-t, DOORS.x0, -tt, 0, 0, H);
  wall(DOORS.x0, DOORS.x1, -tt, 0, DOORS.height, H);
  wall(DOORS.x1, OVERHEAD.x0, -tt, 0, 0, H);
  wall(OVERHEAD.x0, OVERHEAD.x1, -tt, 0, OVERHEAD.height, H);
  wall(OVERHEAD.x1, W + t, -tt, 0, 0, H);
  cut(-t, W + t, -tt, 0, H);
  wall(W, W + t, 0, D + t, 0, H);
  cut(W, W + t, 0, D + t, H);
  // The two walls nearest the default camera are cut low so the room reads like the plan.
  const low = 30;
  wall(-t, 0, 0, D + t, 0, low);
  cut(-t, 0, 0, D + t, low);
  wall(0, W, D, D + t, 0, low);
  cut(0, W, D, D + t, low);
  // Cove base round the inside.
  k.mat(p.offwhite, 0.5);
  for (const [a, b] of [[0, DOORS.x0 - 3], [DOORS.x1 + 3, OVERHEAD.x0 - 3], [OVERHEAD.x1 + 3, W]]) k.box(a, b, 0.3, 5, 0, 0.6);
  k.box(W - 0.6, W, 0.3, 5, 0, D);
  k.box(0, 0.6, 0.3, 5, 0, D);
  k.box(0, W, 0.3, 5, D - 0.6, D);

  // What is seen through the open leaves: the unlit corridor.
  k.mat(mix(p.wall, "#000000", 0.62), 0.9).front(DOORS.x0, DOORS.x1, 0, DOORS.height, -tt - 0.5);

  /* Double door: steel frame, two veneered leaves with vision lites and kick plates, swung in 50 degrees as drawn. */
  k.mat(p.steel, 0.42, 0.4);
  for (const [a, b] of [[DOORS.x0 - 2.2, DOORS.x0 + 1], [DOORS.x1 - 1, DOORS.x1 + 2.2]]) k.box(a, b, 0.3, DOORS.height + 2.2, -tt - 0.6, 0.9, 0.25);
  k.box(DOORS.x0 - 2.2, DOORS.x1 + 2.2, DOORS.height - 1, DOORS.height + 2.2, -tt - 0.6, 0.9, 0.25);
  const leaf = (DOORS.x1 - DOORS.x0) / 2, open = (50 * Math.PI) / 180;
  for (const s of [1, -1]) {
    const turn = s > 0 ? -open : -(Math.PI - open);
    const parts = (g: Kit, fn: () => void) => g.at(s > 0 ? DOORS.x0 : DOORS.x1, 0, 1, turn, 0, fn);
    const w0 = leaf - 13, w1 = leaf - 6, h0 = 38, h1 = 70;
    parts(card, () => {
      card.mat(p.door);
      card.box(0.3, w0, 0.9, DOORS.height - 1.2, -0.88, 0.88);
      card.box(w1, leaf - 0.2, 0.9, DOORS.height - 1.2, -0.88, 0.88);
      card.box(w0, w1, 0.9, h0, -0.88, 0.88);
      card.box(w0, w1, h1, DOORS.height - 1.2, -0.88, 0.88);
    });
    parts(k, () => {
      k.mat(p.glass, 0.08).box(w0, w1, h0, h1, -0.2, 0.2);
      k.mat(p.steel, 0.35, 0.8);
      for (const f of [-1, 1]) {
        k.box(1.5, leaf - 1.5, 2, 12, f * 0.88, f * 1);
        for (const [a, b, c, d] of [[w0 - 0.7, w0, h0 - 0.7, h1 + 0.7], [w1, w1 + 0.7, h0 - 0.7, h1 + 0.7], [w0, w1, h0 - 0.7, h0], [w0, w1, h1, h1 + 0.7]]) k.box(a, b, c, d, f * 0.8, f * 1.15);
        k.cyl([leaf - 3.4, 34, f * 2.6], [leaf - 3.4, 48, f * 2.6], 0.5, 6);
        for (const y of [35.5, 46.5]) k.cyl([leaf - 3.4, y, 0], [leaf - 3.4, y, f * 2.6], 0.35, 5, false);
      }
      for (const y of [10, 42, 74]) k.cyl([0, y - 2.2, 0], [0, y + 2.2, 0], 0.6, 6);
    });
  }

  /* Overhead door: six insulated sections with a window band, tracks, rollers and the spring shaft. */
  const o0 = OVERHEAD.x0, o1 = OVERHEAD.x1, oz = -tt * 0.75, sec = OVERHEAD.height / 6;
  for (let i = 0; i < 6; i++) {
    const y = i * sec;
    k.mat(p.overhead, 0.45, 0.15).box(o0, o1, y + 0.35, y + sec - 0.25, oz - 1, oz + 1, 0.35);
    if (i === 3) {
      for (let j = 0; j < 5; j++) {
        const x = o0 + 10 + j * ((o1 - o0 - 20 - 18) / 4);
        k.mat(p.offwhite, 0.5).box(x - 0.8, x + 18.8, y + 4.2, y + sec - 4.2, oz + 0.9, oz + 1.3);
        k.mat(p.glass, 0.08).front(x, x + 18, y + 5, y + sec - 5, oz + 1.36);
      }
    } else {
      k.mat(mix(p.overhead, "#000000", 0.16), 0.5, 0.15);
      for (const g of [sec * 0.33, sec * 0.66]) k.front(o0 + 2, o1 - 2, y + g - 0.2, y + g + 0.2, oz + 1.03);
    }
    k.mat(p.zinc, 0.45, 0.7);
    for (const x of [o0 + 3, (o0 + o1) / 2, o1 - 3]) if (i) k.box(x - 1, x + 1, y - 2.4, y + 2.4, oz + 1, oz + 1.5);
  }
  k.mat(p.black, 0.9).box(o0, o1, 0.3, 1.2, oz - 1, oz + 1.2);
  k.mat(p.zinc, 0.42, 0.7);
  for (const x of [o0, o1]) {
    const s = x === o0 ? 1 : -1;
    k.box(x, x + s * 0.5, 0.3, OVERHEAD.height, oz + 1.6, oz + 5);
    k.box(x, x + s * 2.4, 0.3, OVERHEAD.height, oz + 4.6, oz + 5);
    // Jamb trim on the room face.
    k.box(x - s * 2.4, x + s * 0.4, 0.3, OVERHEAD.height + 2.4, -0.2, 0.7);
  }
  k.box(o0, o1, OVERHEAD.height, OVERHEAD.height + 2.4, -0.2, 0.7);
  k.mat(p.steel, 0.35, 0.8).cyl([o0 + 2, OVERHEAD.height + 9, 4], [o1 - 2, OVERHEAD.height + 9, 4], 0.7, 8);
  k.mat(p.black, 0.5, 0.4).cyl([o0 + 34, OVERHEAD.height + 9, 4], [o0 + 62, OVERHEAD.height + 9, 4], 1.6, 10);
  k.cyl([o1 - 62, OVERHEAD.height + 9, 4], [o1 - 34, OVERHEAD.height + 9, 4], 1.6, 10);
  k.mat(p.zinc, 0.42, 0.7);
  for (const x of [o0 + 4, o1 - 4]) k.cyl([x - 1.4, OVERHEAD.height + 9, 4], [x + 1.4, OVERHEAD.height + 9, 4], 3, 12);
  for (const x of [o0 + 10, (o0 + o1) / 2, o1 - 10]) k.box(x - 1.2, x + 1.2, OVERHEAD.height + 6, OVERHEAD.height + 12, 0, 4.2);

  /* Columns: precast, chamfered, zinc guards at hand-truck height, a kerb at the foot. */
  for (const c of COLUMNS) {
    const h = COLUMN_SIZE / 2;
    concrete.mat(p.concrete).box(c.px - h, c.px + h, 0.3, H, c.py - h, c.py + h, 0.7);
    k.mat(p.zinc, 0.45, 0.6);
    for (const x of [-1, 1])
      for (const z of [-1, 1]) {
        k.box(c.px + x * h, c.px + x * (h + 0.2), 0.3, 48, c.py + z * h, c.py + z * (h - 2.6));
        k.box(c.px + x * h, c.px + x * (h - 2.6), 0.3, 48, c.py + z * h, c.py + z * (h + 0.2));
      }
    concrete.mat(p.slab).box(c.px - h - 1.2, c.px + h + 1.2, 0.3, 3.4, c.py - h - 1.2, c.py + h + 1.2, 0.5);
    k.mat(p.cut, 0.6).flat(c.px - h + 0.7, c.px + h - 0.7, H + 0.05, c.py - h + 0.7, c.py + h - 0.7);
  }

  workTable(k, card, p);
  sink(k, p);
  husky(k, card, led, p);
  plumbing(k, p);
  return { kit: k.geometry(), floor: floor.geometry(), walls: walls.geometry(), concrete: concrete.geometry(), card: card.geometry(), tubes: led.geometry() };
}

/** Where cut heads lie in the harvest crate on the work table (plan x, height, plan y). */
export const CRATE: V3[] = Array.from({ length: 10 }, (_, i) => [TABLE.x0 + 9 + (i % 2) * 11, TABLE.height + 5.2 + ((i * 3) % 4) * 0.4, TABLE.y0 + 10 + Math.floor(i / 2) * 7]);

/** Stainless packing table: rolled edge, undershelf, bullet feet, with the harvest crate, scale and spare trays on it. */
function workTable(k: Kit, card: Kit, p: Pal) {
  const { x0, x1, y0, y1, height: h } = TABLE;
  k.mat(p.steel, 0.28, 0.85).box(x0, x1, h - 1.5, h, y0, y1, 0.45);
  k.mat(p.zinc, 0.45, 0.7).box(x0 + 2, x1 - 2, 9.4, 10.4, y0 + 2, y1 - 2, 0.2);
  for (const x of [x0 + 2.4, x1 - 2.4])
    for (const y of [y0 + 2.4, (y0 + y1) / 2, y1 - 2.4]) {
      k.mat(p.steel, 0.32, 0.8).cyl([x, 2.4, y], [x, h - 1.5, y], 0.8, 8, false);
      k.mat(p.black, 0.6).cyl([x, 0.3, y], [x, 2.4, y], 0.95, 8);
    }
  // Vented harvest crate, open at the top.
  const c0 = x0 + 2, c1 = x1 - 3, z0 = y0 + 4, z1 = y0 + 44, a = h, b = h + 9;
  k.mat(p.offwhite, 0.5).box(c0, c1, a, a + 0.6, z0, z1);
  for (const [l, r, s, e] of [[c0, c0 + 0.7, z0, z1], [c1 - 0.7, c1, z0, z1], [c0, c1, z0, z0 + 0.7], [c0, c1, z1 - 0.7, z1]]) {
    k.box(l, r, a, a + 2.2, s, e);
    k.box(l, r, a + 3, a + 5, s, e);
    k.box(l - 0.3, r + 0.3, a + 5.8, b, s - 0.3, e + 0.3);
  }
  // Bench scale.
  k.mat(p.black, 0.5).box(x0 + 7, x1 - 7, h, h + 2, y1 - 40, y1 - 24, 0.4);
  k.mat(p.steel, 0.28, 0.85).box(x0 + 6.4, x1 - 6.4, h + 2.2, h + 2.8, y1 - 40.6, y1 - 23.4, 0.2);
  // Nested trays, and boxes on the shelf below.
  k.mat(p.black, 0.62);
  for (let i = 0; i < 6; i++) k.box(x0 + 4.5 + (i % 2) * 0.3, x0 + 25.5 + (i % 2) * 0.3, h + i * 0.75, h + i * 0.75 + 0.5, y1 - 17, y1 - 5);
  for (const [z, w] of [[y0 + 8, 20], [y0 + 31, 18], [y0 + 60, 24]]) box(card, p, x0 + 4, x1 - 4, 10.4, 10.4 + 12, z, z + w);
}

/** A closed carton with its flap seam and tape. */
function box(g: Kit, p: Pal, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) {
  const zm = (z0 + z1) / 2, xm = (x0 + x1) / 2;
  g.mat(p.cardboard).box(x0, x1, y0, y1, z0, z1, 0.2);
  g.mat(p.tape);
  if (x1 - x0 > z1 - z0) {
    g.flat(x0 + 0.2, x1 - 0.2, y1 + 0.04, zm - 1.1, zm + 1.1);
    g.front(xm - 3.4, xm + 3.4, y0 + 3.2, y0 + 6.8, z1 + 0.04);
  } else {
    g.flat(xm - 1.1, xm + 1.1, y1 + 0.04, z0 + 0.2, z1 - 0.2);
    g.front(xm - 1.1, xm + 1.1, y1 - 3, y1 - 0.1, z1 + 0.04);
  }
}

/** Three-bay stainless sink with a splashback, taps and wastes; the dosing board and supply manifold are on the wall above it. */
function sink(k: Kit, p: Pal) {
  const { x0, x1, y0, y1, height: h, bays } = BENCH;
  const bw = (x1 - x0) / bays;
  const steel = () => k.mat(p.steel, 0.27, 0.85);
  steel();
  // Rim around the bowls, then each bowl's inside.
  k.box(x0, x1, h - 1.2, h, y1 - 2.4, y1, 0.35);
  k.box(x0, x1, h - 1.2, h, y0, y0 + 3.6);
  k.box(x0, x1, h, h + 9, y0, y0 + 0.9, 0.3);
  for (let i = 0; i <= bays; i++) k.box(x0 + i * bw - (i ? 1.4 : 0), x0 + i * bw + (i === bays ? 0 : 1.4), h - 1.2, h, y0 + 3.6, y1 - 2.4);
  for (let i = 0; i < bays; i++) {
    const a = x0 + i * bw + 1.4, b = a + bw - 2.8, c = y0 + 3.6, d = y1 - 2.4, f = h - 12;
    steel();
    k.quad([a, f, c], [b, f, c], [b, h, c], [a, h, c], [0, 0, 1]);
    k.quad([a, f, d], [b, f, d], [b, h, d], [a, h, d], [0, 0, -1]);
    k.quad([a, f, c], [a, f, d], [a, h, d], [a, h, c], [1, 0, 0]);
    k.quad([b, f, c], [b, f, d], [b, h, d], [b, h, c], [-1, 0, 0]);
    k.mat(p.zinc, 0.4, 0.8).flat(a, b, f, c, d);
    k.mat(p.black, 0.6).cyl([(a + b) / 2, f, (c + d) / 2], [(a + b) / 2, f + 0.15, (c + d) / 2], 1.7, 10);
    // Outer shell and waste pipe.
    steel().box(a - 0.5, b + 0.5, f - 0.6, h - 1.2, d, d + 0.5);
    k.box(a - 0.5, b + 0.5, f - 0.7, f - 0.1, c, d);
    k.mat(p.offwhite, 0.4).cyl([(a + b) / 2, 21.6, (c + d) / 2], [(a + b) / 2, f, (c + d) / 2], 0.9, 7, false);
  }
  k.mat(p.offwhite, 0.4).cyl([x0 + bw / 2, 21.6, 13.4], [x1 + 2, 21.2, 13.4], 0.95, 7);
  k.cyl([x1 + 2, 21.2, 13.4], [x1 + 2, 0.3, 13.4], 0.95, 7);
  // The nutrient reservoir under the bench: a ribbed white tank with its lid and the suction line to the manifold.
  k.mat(p.white, 0.45).box(x0 + 4, x1 - 4, 1.2, 18, y0 + 3, y1 - 2.6, 1);
  for (let x = x0 + 12; x < x1 - 8; x += 9) k.box(x, x + 1.6, 2.4, 16.8, y1 - 2.6, y1 - 2.1);
  k.mat(p.husky, 0.55).cyl([x0 + 16, 18, 13], [x0 + 16, 19.2, 13], 4.2, 12);
  k.mat(p.water, 0.3).tube([[x1 - 10, 18, 8], [x1 - 10, 20.4, 8], [x1 - 6, 21, 5], [x1 + 1.6, 21, 4], [x1 + 1.6, 26, 4], [x1 + 1.6, h + 17, 5], [x0 + 60, h + 17, 6]], 0.6, 7);
  steel();
  for (const x of [x0 + 1.6, x1 - 1.6]) for (const y of [y0 + 2, y1 - 1.8]) k.cyl([x, 0.3, y], [x, h - 1.2, y], 0.8, 8, false);
  for (const x of [x0 + 1.6, x1 - 1.6]) k.cyl([x, 9, y0 + 2], [x, 9, y1 - 1.8], 0.6, 6, false);
  for (const i of [1, 2]) {
    const x = x0 + i * bw;
    k.tube([[x, h + 4, y0 + 0.9], [x, h + 4, y0 + 3], [x, h + 13, y0 + 3.4], [x, h + 15, y0 + 6], [x, h + 14.4, y0 + 9.4], [x, h + 12, y0 + 10]], 0.55, 7);
    for (const e of [-2.6, 2.6]) k.cyl([x + e, h + 4, y0 + 0.9], [x + e, h + 4, y0 + 3], 0.7, 7);
  }
  // Dosing board: controller with a small dark screen, three pump heads, a filter.
  k.mat(p.offwhite, 0.5).box(x0 + 4, x0 + 46, h + 22, h + 46, 0, 0.8);
  k.mat(p.husky, 0.45).box(x0 + 7, x0 + 19, h + 31, h + 43, 0.8, 3.6, 0.5);
  k.mat(p.glass, 0.1).front(x0 + 8.5, x0 + 17.5, h + 35, h + 41, 3.66);
  for (let i = 0; i < 3; i++) {
    const x = x0 + 25 + i * 7.5;
    k.mat(p.husky, 0.45).box(x - 2.6, x + 2.6, h + 34, h + 41, 0.8, 3.6, 0.4);
    k.mat(p.steel, 0.35, 0.6).cyl([x, h + 37.5, 3.6], [x, h + 37.5, 4.5], 1.7, 10);
    k.mat(p.black, 0.6).tube(curve([x, h + 34, 2.4], [x, h + 27, 2.4], [x + 4, h + 25, 3], [x0 + 54, h + 25 + i, 4], 6), 0.25, 4);
  }
  k.mat(p.white, 0.35).cyl([x0 + 60, h + 14, 5], [x0 + 60, h + 24, 5], 2.4, 10);
  k.mat(p.black, 0.5).cyl([x0 + 60, h + 24, 5], [x0 + 60, h + 26.4, 5], 2.7, 10);
}

/** Three Husky units: punched posts with braced ends, step beams, decks, 4 ft seedling lights, cartons below. */
function husky(k: Kit, card: Kit, led: Cards, p: Pal) {
  const uw = (HUSKY.x1 - HUSKY.x0) / HUSKY.units, u = HUSKY.upright, H = HUSKY.height;
  for (let n = 0; n < HUSKY.units; n++) {
    const x0 = HUSKY.x0 + n * uw, x1 = x0 + uw, cx = (x0 + x1) / 2;
    for (const px of [x0 + 0.15, x1 - u - 0.15]) {
      for (const pz of [1, HUSKY.depth - u]) {
        k.mat(p.husky, 0.48, 0.3).box(px, px + u, 0.3, H, pz, pz + u, 0.35);
        k.mat(p.black, 0.6).box(px - 0.1, px + u + 0.1, 0.3, 1.4, pz - 0.2, pz + u + 0.2);
        // Punched slots up the front posts.
        if (pz > 1) for (let y = 6; y < H - 3; y += 4) for (const e of [1.3, u - 1.3]) k.front(px + e - 0.3, px + e + 0.3, y, y + 1.6, pz + u + 0.03);
      }
      // End frame: rungs and diagonals.
      k.mat(p.huskyBeam, 0.5, 0.3);
      const m = px + u / 2, za = 1 + u, zb = HUSKY.depth - u;
      for (const y of [8, 30, 52, 72]) k.box(m - 0.7, m + 0.7, y - 0.8, y + 0.8, za, zb);
      for (const [a, b] of [[8, 30], [52, 30], [52, 72]]) k.cyl([m, a, za], [m, b, zb], 0.6, 5, false);
    }
    HUSKY.shelves.forEach((h) => {
      for (const pz of [u / 2 + 1, HUSKY.depth - u / 2]) {
        k.mat(p.huskyBeam, 0.45, 0.3).box(x0 + u, x1 - u, h - 1.5, h + 1.5, pz - 0.9, pz + 0.9, 0.3);
        k.mat(p.steel, 0.4, 0.7);
        for (const x of [x0 + u + 1.2, x1 - u - 1.2]) k.box(x - 0.9, x + 0.9, h - 1.9, h + 1.9, pz + 0.9, pz + 1.1);
      }
      card.mat(p.deck).box(x0 + u - 0.5, x1 - u + 0.5, h + 1, h + 1.7, 3, HUSKY.depth - 2.2);
    });
    // Seedling lights: a slim white housing on chains with two tubes.
    for (const h of HUSKY.lights) {
      const l = HUSKY.lightLength / 2;
      k.mat(p.white, 0.4).box(cx - l, cx + l, h + 0.7, h + 1.6, HUSKY.depth * 0.33 - 1.6, HUSKY.depth * 0.67 + 1.6, 0.2);
      for (const e of [-1, 1]) k.box(cx + e * l, cx + e * (l + 0.9), h - 0.8, h + 1.7, HUSKY.depth * 0.33 - 1.8, HUSKY.depth * 0.67 + 1.8, 0.2);
      for (const pz of [HUSKY.depth * 0.33, HUSKY.depth * 0.67]) led.add(cx - l - ROOM.width / 2, cx + l - ROOM.width / 2, h - 0.55, h + 0.55, pz + 0.6 - ROOM.depth / 2, 1, 0, 0, 0.001);
      k.mat(p.white, 0.4);
      for (const pz of [HUSKY.depth * 0.33, HUSKY.depth * 0.67]) k.cyl([cx - l, h, pz], [cx + l, h, pz], 0.55, 6, false);
    }
    // Spare trays, nested, on the top shelf.
    k.mat(p.black, 0.62);
    for (let i = 0; i < 4 + n; i++) k.box(x0 + 12 + (i % 2) * 0.4, x0 + 33 + (i % 2) * 0.4, 76.8 + i * 0.7, 77.2 + i * 0.7, 10, 21);
  }
  // Boxes under the middle unit, as in the elevation.
  const mid = HUSKY.x0 + uw * 1.5;
  box(card, p, mid - 26, mid - 2, 0.3, 11, 6, 26);
  box(card, p, mid + 2, mid + 26, 0.3, 11, 6, 26);
}

/** Supply from the sink's manifold: trunk along the doors' wall and down both side aisles, a valved header over every row; each row's return drops to the trench drain. */
function plumbing(k: Kit, p: Pal) {
  const trunk = 6, lx = 18, rx = ROOM.width - 18, r = 1;
  const last = Math.max(...ROWS.map((q) => q.cy));
  const water = () => k.mat(p.water, 0.3);
  const fit = () => k.mat(p.white, 0.36);
  const sx = (BENCH.x0 + BENCH.x1) / 2 + 24, h = BENCH.height;
  // Riser with a union, a ball valve and the manifold it feeds.
  water().cyl([sx, h + 20, trunk], [sx, HEADER, trunk], r, 9, false);
  k.cyl([BENCH.x0 + 8, h + 17, trunk], [sx + 3, h + 17, trunk], r, 9);
  fit().cyl([sx, h + 15, trunk], [sx, h + 21, trunk], 1.55, 9);
  for (let i = 0; i < 4; i++) {
    const x = BENCH.x0 + 11 + i * 9;
    fit().cyl([x - 1.6, h + 17, trunk], [x + 1.6, h + 17, trunk], 1.4, 8);
    valve(k, p, [x, h + 13.4, trunk]);
    water().cyl([x, h + 9, trunk], [x, h + 17, trunk], 0.6, 7);
  }
  valve(k, p, [sx, h + 40, trunk], 1.5);
  water();
  k.cyl([lx, HEADER, trunk], [rx, HEADER, trunk], r, 9, false);
  for (const x of [lx, rx]) k.cyl([x, HEADER, trunk], [x, HEADER, last], r, 9, false);
  fit();
  for (const x of [lx, rx]) {
    const s = x === lx ? 1 : -1;
    k.cyl([x - s * 1.4, HEADER, trunk], [x + s * 3.4, HEADER, trunk], 1.5, 9);
    k.cyl([x, HEADER, trunk - 1.4], [x, HEADER, trunk + 3.4], 1.5, 9);
  }
  k.cyl([sx - 3, HEADER, trunk], [sx + 3, HEADER, trunk], 1.5, 9);
  // Wall brackets.
  k.mat(p.offwhite, 0.45);
  for (let x = 60; x < ROOM.width; x += 72) k.box(x - 0.7, x + 0.7, HEADER - 1.9, HEADER - 1, 0, trunk + 1.4);
  for (let z = 70; z < last; z += 64) k.box(ROOM.width, rx - 1.4, HEADER - 1.9, HEADER - 1, z - 0.7, z + 0.7);

  for (const q of ROWS) {
    const left = q.side === "L", from = left ? lx : rx, to = left ? q.x1 : q.x0, s = left ? 1 : -1;
    water().cyl([from, HEADER, q.cy], [to, HEADER, q.cy], 0.75, 8);
    fit().cyl([from, HEADER, q.cy - 2.6], [from, HEADER, q.cy + 2.6], 1.5, 9);
    k.cyl([from, HEADER, q.cy], [from + s * 3, HEADER, q.cy], 1.2, 8);
    k.cyl([to - s * 1.2, HEADER, q.cy], [to + s * 0.6, HEADER, q.cy], 1.1, 8);
    valve(k, p, [from + s * 7, HEADER, q.cy], 1.15, true);
    // Straps from the top rails (frames) or the bridging pipes (open rows).
    k.mat(p.zinc, 0.42, 0.7);
    for (const x of [q.x0 + 14, q.x1 - 14]) k.box(x - 0.3, x + 0.3, HEADER - 0.9, FRAME.height + 1, q.cy - 0.2, q.cy + 0.2);
    // Return under the deck, out past the last cart and down through the grate.
    const y = CART.deck - 3, end = left ? 20 : ROOM.width - 20;
    fit().tube([[left ? q.x1 - 6 : q.x0 + 6, y, q.cy], [left ? q.x0 + 6 : q.x1 - 6, y, q.cy], [end + s * 3, y - 0.6, q.cy], [end + s * 0.8, y - 1.4, q.cy], [end, y - 3.4, q.cy], [end, 0.6, q.cy]], 0.85, 7);
    for (const x of cartXs(q)) k.cyl([x + CART.length - 7.4, y, q.cy], [x + CART.length - 4.6, y, q.cy], 1.2, 7);
  }

  // Pipes that bridge the frames, and the black feeds that sag between them, as in the end view.
  for (const run of RUNS) {
    const rows = ROWS.filter((q) => q.side === run.side);
    const z0 = rows[0].cy - FRAME.depth / 2, z1 = rows[rows.length - 1].cy + FRAME.depth / 2, y = FRAME.height + 1.9;
    for (const x of [run.x0 + 14, run.x0 + FRAME.length - 14]) {
      fit().cyl([x, y, z0 - 4], [x, y, z1 + 4], 0.75, 7);
      for (const q of rows) if (q.kind === "frame") for (const e of [-1, 1]) k.box(x - 1.3, x + 1.3, FRAME.height - 0.9, y + 1, q.cy + e * (FRAME.depth / 2) - 1.5, q.cy + e * (FRAME.depth / 2) + 1.5, 0.3);
    }
    for (const q of rows) {
      if (q.kind !== "open") continue;
      const a = q.cy - 32.5, b = q.cy + 32.5;
      k.mat(p.black, 0.6);
      for (const x of [run.x0 + 8, run.x0 + FRAME.length - 8]) k.tube(curve([x, FRAME.height - 1, a], [x, FRAME.height - 15, a + 16], [x, FRAME.height - 15, b - 16], [x, FRAME.height - 1, b], 12), 0.42, 5);
    }
  }
}

/** A ball valve: body, union nuts and a lever. */
function valve(k: Kit, p: Pal, [x, y, z]: V3, r = 0.9, flat = false) {
  const d: V3 = flat ? [1, 0, 0] : [0, 1, 0];
  const at = (t: number): V3 => [x + d[0] * t, y + d[1] * t, z];
  k.mat(p.offwhite, 0.4).cyl(at(-r * 1.8), at(r * 1.8), r * 1.35, 8);
  k.mat(p.black, 0.5);
  for (const s of [-1, 1]) k.cyl(at(s * r * 1.6), at(s * r * 2.6), r * 1.6, 8);
  if (flat) {
    k.cyl([x, y, z], [x, y + r * 2.4, z], r * 0.5, 6);
    k.box(x - r * 0.5, x + r * 3.6, y + r * 2.2, y + r * 2.8, z - r * 0.5, z + r * 0.5);
  } else {
    k.cyl([x, y, z], [x, y, z + r * 2.4], r * 0.5, 6);
    k.box(x - r * 0.5, x + r * 0.5, y - r * 3.2, y + r * 0.5, z + r * 2.2, z + r * 2.8);
  }
}
