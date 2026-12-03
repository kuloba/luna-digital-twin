import { PALETTE } from "@/scene/Context";
import { ZONES, TRUCK_YARD } from "@/sim/layout";
import type { SiteId } from "@/sim/sites";

/**
 * The ground under the sites that have no 3D twin in this demo, painted once
 * into a canvas the sky shader samples, in the twin's own map style (the pale
 * palette of Context.tsx, white roofs, soft shadows to the north-east from the
 * twin's sun), so every site reads as part of one product. Kent normally
 * shows the twin itself (see bridge.ts); its painting is only a stand-in for
 * the first moment before the twin has photographed itself.
 *
 * The canvas is turned so that "up" matches the twin's plan view: looking
 * south, glasshouse at the upper right.
 */
export const GROUND_PX = 2048;
/** Metres the canvas spans edge to edge. */
export const GROUND_M = 1600;
const S = GROUND_PX / GROUND_M; // px per metre
const C0 = GROUND_PX / 2;

/** World (x east, z south, metres from the campus centre) to canvas px, rotated 180°. */
const px = (x: number) => C0 - x * S;
const py = (z: number) => C0 - z * S;

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas() {
  const c = document.createElement("canvas");
  c.width = c.height = GROUND_PX;
  return c;
}

type Pal = (typeof PALETTE)["light"] & { bg: string; roof: string; glass: string; ridge: string; shadow: string; slab: string; tree: string };

/** The twin's palette for the ground, in either theme. */
export function groundPalette(dark: boolean): Pal {
  return dark
    ? { ...PALETTE.dark, bg: "#0b121b", roof: "#1c2735", glass: "#1a2a36", ridge: "rgba(120,160,190,0.22)", shadow: "rgba(0,0,0,0.45)", slab: "#16202c", tree: "#13241f" }
    : { ...PALETTE.light, bg: "#eef1f4", roof: "#fbfcfd", glass: "#eef4f6", ridge: "rgba(140,165,180,0.35)", shadow: "rgba(40,55,75,0.13)", slab: "#f7f9fa", tree: "#cbdcc8" };
}

export async function paintGround(id: SiteId, dark = false): Promise<HTMLCanvasElement> {
  const c = canvas();
  const g = c.getContext("2d")!;
  const pal = groundPalette(dark);
  if (id === "KENT") await paintKent(g, pal);
  else if (id === "SALINAS") paintSalinas(g, pal);
  else paintLeamington(g, pal);
  grain(g, dark ? 0.025 : 0.018);
  return c;
}

/* ------------------------------------------------------------------ */
/* Shared bits                                                         */
/* ------------------------------------------------------------------ */

/** Very fine tone so flat fills don't band when the camera is low. */
function grain(g: CanvasRenderingContext2D, a: number) {
  const r = rng(7);
  for (let i = 0; i < 40000; i++) {
    g.fillStyle = r() < 0.5 ? `rgba(0,0,0,${a * r()})` : `rgba(255,255,255,${a * r()})`;
    g.fillRect(r() * GROUND_PX, r() * GROUND_PX, 1 + r() * 2, 1 + r() * 2);
  }
}

/** Sun from the south-west, as in the twin: shadows fall north-east, which on this canvas is down and left. */
const SH = [-3, 4] as const;

function trees(g: CanvasRenderingContext2D, pal: Pal, n: number, seed: number, keepOut?: (x: number, y: number) => boolean) {
  const r = rng(seed);
  for (let i = 0; i < n; i++) {
    const cx = r() * GROUND_PX;
    const cy = r() * GROUND_PX;
    if (keepOut?.(cx, cy)) continue;
    const k = 3 + Math.floor(r() * 8);
    for (let j = 0; j < k; j++) {
      const x = cx + (r() - 0.5) * 26;
      const y = cy + (r() - 0.5) * 26;
      const rad = 2.5 + r() * 4;
      g.fillStyle = pal.shadow;
      g.beginPath();
      g.arc(x + SH[0] * 0.6, y + SH[1] * 0.6, rad, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = pal.tree;
      g.beginPath();
      g.arc(x, y, rad, 0, Math.PI * 2);
      g.fill();
    }
  }
}

function block(g: CanvasRenderingContext2D, pal: Pal, x: number, y: number, w: number, h: number, kind: "roof" | "glass" = "roof", opts: { ridge?: number; vertical?: boolean; lift?: number } = {}) {
  const lift = opts.lift ?? 1;
  g.fillStyle = pal.shadow;
  g.fillRect(x + SH[0] * lift, y + SH[1] * lift, w, h);
  g.fillStyle = kind === "glass" ? pal.glass : pal.roof;
  g.fillRect(x, y, w, h);
  if (kind === "glass") {
    const ridge = opts.ridge ?? 4;
    g.strokeStyle = pal.ridge;
    g.lineWidth = 1;
    g.beginPath();
    if (opts.vertical) for (let i = x + ridge; i < x + w; i += ridge) (g.moveTo(i + 0.5, y), g.lineTo(i + 0.5, y + h));
    else for (let i = y + ridge; i < y + h; i += ridge) (g.moveTo(x, i + 0.5), g.lineTo(x + w, i + 0.5));
    g.stroke();
  }
  g.strokeStyle = pal.ridge;
  g.lineWidth = 1;
  g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
}

function road(g: CanvasRenderingContext2D, pal: Pal, draw: () => void, w: number, major = true) {
  g.lineCap = "round";
  g.lineJoin = "round";
  g.strokeStyle = pal.shadow;
  g.lineWidth = w + 2;
  draw();
  g.stroke();
  g.strokeStyle = major ? pal.road : pal.minor;
  g.lineWidth = w;
  draw();
  g.stroke();
}

function polyPath(g: CanvasRenderingContext2D, p: number[]) {
  g.beginPath();
  for (let i = 0; i + 1 < p.length; i += 2) (i ? g.lineTo : g.moveTo).call(g, px(p[i]), py(p[i + 1]));
  g.closePath();
}

function linePath(g: CanvasRenderingContext2D, p: number[]) {
  g.beginPath();
  for (let i = 0; i + 1 < p.length; i += 2) (i ? g.lineTo : g.moveTo).call(g, px(p[i]), py(p[i + 1]));
}

/** Soft field and parcel patches over the base colour. */
function parcels(g: CanvasRenderingContext2D, n: number, seed: number, colors: string[]) {
  const r = rng(seed);
  for (let i = 0; i < n; i++) {
    g.fillStyle = colors[Math.floor(r() * colors.length)];
    g.globalAlpha = 0.7;
    g.fillRect(r() * GROUND_PX, r() * GROUND_PX, 80 + r() * 260, 60 + r() * 200);
  }
  g.globalAlpha = 1;
}

/* ------------------------------------------------------------------ */
/* Kent: a stand-in until the twin has photographed itself             */
/* ------------------------------------------------------------------ */

interface ContextData {
  roads: { k: string; w: number; lines: number[][] }[];
  rail: number[][];
  water: { w: number; p: number[] }[];
  areas: Record<"water" | "green" | "field" | "paved", number[][]>;
  buildings: { h: number; p: number[] }[];
}

async function paintKent(g: CanvasRenderingContext2D, pal: Pal) {
  g.fillStyle = pal.bg;
  g.fillRect(0, 0, GROUND_PX, GROUND_PX);
  let d: ContextData | undefined;
  try {
    const res = await fetch("/context/kent.json");
    d = res.ok ? await res.json() : undefined;
  } catch {
    d = undefined;
  }
  if (d) {
    const fill = (polys: number[][], color: string) => {
      g.fillStyle = color;
      for (const p of polys) (polyPath(g, p), g.fill());
    };
    fill(d.areas.field, pal.field);
    fill(d.areas.green, pal.green);
    fill(d.areas.paved, pal.paved);
    fill(d.areas.water, pal.water);
    for (const rd of d.roads) for (const l of rd.lines) road(g, pal, () => linePath(g, l), rd.w * S, rd.w >= 8);
    for (const b of d.buildings) {
      g.save();
      g.translate(SH[0], SH[1]);
      g.fillStyle = pal.shadow;
      polyPath(g, b.p);
      g.fill();
      g.restore();
      g.fillStyle = pal.building;
      polyPath(g, b.p);
      g.fill();
    }
  }
  const rect = (x0: number, z0: number, x1: number, z1: number) => [px(x1), py(z1), (x1 - x0) * S, (z1 - z0) * S] as const;
  const [sx, sy, sw, sh] = rect(-62, -50, 62, 50);
  g.fillStyle = pal.slab;
  g.fillRect(sx, sy, sw, sh);
  const [yx, yy, yw, yh] = rect(TRUCK_YARD[0], TRUCK_YARD[1], TRUCK_YARD[2], TRUCK_YARD[3]);
  g.fillRect(yx, yy, yw, yh);
  for (const z of ZONES) {
    const [x, y, w, h] = rect(...z.bounds);
    block(g, pal, x, y, w, h, z.id === "GH" ? "glass" : "roof", { ridge: 3.2, vertical: true, lift: 0.6 });
  }
}

/* ------------------------------------------------------------------ */
/* Salinas: valley row crops around a glasshouse range                  */
/* ------------------------------------------------------------------ */

function paintSalinas(g: CanvasRenderingContext2D, pal: Pal) {
  const r = rng(23);
  g.fillStyle = pal.field;
  g.fillRect(0, 0, GROUND_PX, GROUND_PX);
  g.save();
  g.translate(C0, C0);
  g.rotate(-0.38);
  const span = 2600;
  // Field blocks on a farm-road grid, rows drawn as faint hairlines.
  for (let by = -span / 2; by < span / 2; by += 230) {
    for (let bx = -span / 2; bx < span / 2; bx += 330) {
      const split = r() < 0.5 ? 1 : 2;
      for (let s = 0; s < split; s++) {
        const w = 320 / split - 6;
        const x = bx + s * (320 / split);
        const k = r();
        g.fillStyle = k < 0.45 ? pal.green : k < 0.8 ? pal.field : pal.paved;
        g.fillRect(x, by, w, 222);
        g.strokeStyle = pal.ridge;
        g.globalAlpha = 0.5;
        g.lineWidth = 1;
        g.beginPath();
        if (r() < 0.7) for (let i = by + 2; i < by + 222; i += 4) (g.moveTo(x, i), g.lineTo(x + w, i));
        else for (let i = x + 2; i < x + w; i += 4) (g.moveTo(i, by), g.lineTo(i, by + 222));
        g.stroke();
        g.globalAlpha = 1;
      }
    }
  }
  g.fillStyle = pal.minor;
  for (let by = -span / 2; by < span / 2; by += 230) g.fillRect(-span / 2, by - 8, span, 6);
  g.restore();
  // US-101 and the Salinas River.
  g.strokeStyle = pal.water;
  g.lineWidth = 30;
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(2100, -40);
  g.bezierCurveTo(1700, 600, 1900, 1200, 1500, 2100);
  g.stroke();
  road(g, pal, () => {
    g.beginPath();
    g.moveTo(-100, 300);
    g.bezierCurveTo(700, 520, 1300, 1500, 2200, 1750);
  }, 16);
  trees(g, pal, 70, 9, (x, y) => Math.abs(x - C0) < 260 && Math.abs(y - C0) < 240);
  // The glasshouse range: two big blocks, a packhouse, the fertigation yard.
  g.fillStyle = pal.slab;
  g.fillRect(C0 - 250, C0 - 220, 500, 440);
  block(g, pal, C0 - 235, C0 - 205, 220, 260, "glass", { ridge: 4, vertical: true });
  block(g, pal, C0 + 15, C0 - 205, 220, 260, "glass", { ridge: 4, vertical: true });
  block(g, pal, C0 - 235, C0 + 75, 300, 90);
  g.fillStyle = pal.water;
  g.fillRect(C0 + 95, C0 + 80, 140, 70);
  for (let i = 0; i < 4; i++) {
    g.fillStyle = pal.shadow;
    g.beginPath();
    g.arc(C0 + 110 + i * 34 + SH[0], C0 + 180 + SH[1], 10, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = pal.roof;
    g.beginPath();
    g.arc(C0 + 110 + i * 34, C0 + 180, 10, 0, Math.PI * 2);
    g.fill();
  }
}

/* ------------------------------------------------------------------ */
/* Leamington: greenhouse district                                      */
/* ------------------------------------------------------------------ */

function paintLeamington(g: CanvasRenderingContext2D, pal: Pal) {
  const r = rng(41);
  g.fillStyle = pal.bg;
  g.fillRect(0, 0, GROUND_PX, GROUND_PX);
  parcels(g, 70, 41, [pal.field, pal.paved, pal.green]);
  // Concession roads on a grid.
  for (let y = 120; y < GROUND_PX; y += 520) road(g, pal, () => (g.beginPath(), g.moveTo(0, y), g.lineTo(GROUND_PX, y)), 9);
  for (let x = 260; x < GROUND_PX; x += 640) road(g, pal, () => (g.beginPath(), g.moveTo(x, 0), g.lineTo(x, GROUND_PX)), 9);
  // Greenhouse ranges, the region's signature.
  for (let i = 0; i < 46; i++) {
    const w = 90 + r() * 260, h = 70 + r() * 200;
    const x = r() * (GROUND_PX - w), y = r() * (GROUND_PX - h);
    if (Math.abs(x + w / 2 - C0) < 260 && Math.abs(y + h / 2 - C0) < 230) continue;
    block(g, pal, x, y, w, h, "glass", { ridge: 3.5, vertical: r() < 0.5 });
  }
  trees(g, pal, 90, 13, (x, y) => Math.abs(x - C0) < 220 && Math.abs(y - C0) < 200);
  // The vertical farm: one big insulated box, a seeding glasshouse, a cold store.
  g.fillStyle = pal.slab;
  g.fillRect(C0 - 200, C0 - 170, 400, 340);
  block(g, pal, C0 - 180, C0 - 150, 230, 180, "roof", { lift: 1.6 });
  block(g, pal, C0 + 70, C0 - 150, 110, 120, "glass", { ridge: 3 });
  block(g, pal, C0 - 180, C0 + 50, 150, 90);
}
