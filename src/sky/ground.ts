import { ZONES, TRUCK_YARD } from "@/sim/layout";
import type { SiteId } from "@/sim/sites";

/**
 * The ground under each site's sky, painted once into a canvas the sky shader
 * samples: what you see from 1,000 ft on a clear day. Kent is drawn from the
 * same OpenStreetMap context the 3D twin uses, with the campus roofs from the
 * twin's own layout; Salinas and Leamington are painted procedurally in the
 * style of their regions (valley row crops; a glasshouse district under snow).
 *
 * The canvas is turned so that "up" matches the twin's default view: looking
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

export async function paintGround(id: SiteId): Promise<HTMLCanvasElement> {
  const c = canvas();
  const g = c.getContext("2d")!;
  if (id === "KENT") await paintKent(g);
  else if (id === "SALINAS") paintSalinas(g);
  else paintLeamington(g);
  grain(g, id === "LEAMINGTON" ? 0.035 : 0.05);
  return c;
}

/* ------------------------------------------------------------------ */
/* Shared bits                                                         */
/* ------------------------------------------------------------------ */

/** Fine aerial texture: tiny light and dark specks so flat fills don't read as vector art. */
function grain(g: CanvasRenderingContext2D, a: number) {
  const r = rng(7);
  for (let i = 0; i < 60000; i++) {
    g.fillStyle = r() < 0.5 ? `rgba(0,0,0,${a * r()})` : `rgba(255,255,255,${a * r()})`;
    g.fillRect(r() * GROUND_PX, r() * GROUND_PX, 1 + r() * 2, 1 + r() * 2);
  }
}

function trees(g: CanvasRenderingContext2D, n: number, seed: number, color: string, keepOut?: (x: number, y: number) => boolean) {
  const r = rng(seed);
  for (let i = 0; i < n; i++) {
    // Clumps: a centre and a few crowns around it.
    const cx = r() * GROUND_PX;
    const cy = r() * GROUND_PX;
    if (keepOut?.(cx, cy)) continue;
    const k = 3 + Math.floor(r() * 9);
    for (let j = 0; j < k; j++) {
      const x = cx + (r() - 0.5) * 26;
      const y = cy + (r() - 0.5) * 26;
      const rad = 2.5 + r() * 4.5;
      g.fillStyle = "rgba(0,0,0,0.18)";
      g.beginPath();
      g.arc(x + 2.2, y + 2.6, rad, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = color;
      g.beginPath();
      g.arc(x, y, rad, 0, Math.PI * 2);
      g.fill();
    }
  }
}

/** A glass roof: pale panel with ridge lines and a soft shadow on the low-sun side. */
function glassRoof(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, opts: { ridge?: number; tint?: string; vertical?: boolean } = {}) {
  const ridge = opts.ridge ?? 4;
  g.fillStyle = "rgba(20,30,40,0.22)";
  g.fillRect(x + 3, y + 4, w, h);
  g.fillStyle = opts.tint ?? "#dfe6ea";
  g.fillRect(x, y, w, h);
  g.strokeStyle = "rgba(120,140,155,0.45)";
  g.lineWidth = 1;
  g.beginPath();
  if (opts.vertical) for (let i = x + ridge; i < x + w; i += ridge) (g.moveTo(i + 0.5, y), g.lineTo(i + 0.5, y + h));
  else for (let i = y + ridge; i < y + h; i += ridge) (g.moveTo(x, i + 0.5), g.lineTo(x + w, i + 0.5));
  g.stroke();
  g.strokeStyle = "rgba(255,255,255,0.55)";
  g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
}

function flatRoof(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color = "#e4e3df", units = true, seed = 1) {
  g.fillStyle = "rgba(20,25,30,0.25)";
  g.fillRect(x + 3, y + 4, w, h);
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
  g.strokeStyle = "rgba(0,0,0,0.12)";
  g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  if (!units) return;
  const r = rng(seed);
  const n = Math.floor((w * h) / 900);
  for (let i = 0; i < n; i++) {
    const ux = x + 4 + r() * (w - 12);
    const uy = y + 4 + r() * (h - 10);
    g.fillStyle = "rgba(0,0,0,0.12)";
    g.fillRect(ux + 1, uy + 1.5, 5, 4);
    g.fillStyle = "#c9cbcc";
    g.fillRect(ux, uy, 5, 4);
  }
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

/* ------------------------------------------------------------------ */
/* Kent: OpenStreetMap context + the twin's campus                      */
/* ------------------------------------------------------------------ */

interface ContextData {
  roads: { k: string; w: number; lines: number[][] }[];
  rail: number[][];
  water: { w: number; p: number[] }[];
  areas: Record<"water" | "green" | "field" | "paved", number[][]>;
  buildings: { h: number; p: number[] }[];
}

async function paintKent(g: CanvasRenderingContext2D) {
  // Green River valley floor: fields and turf between warehouses.
  g.fillStyle = "#9eab83";
  g.fillRect(0, 0, GROUND_PX, GROUND_PX);
  const r = rng(11);
  for (let i = 0; i < 140; i++) {
    g.fillStyle = ["#a7b28a", "#96a37b", "#aeb38f", "#8f9d74"][Math.floor(r() * 4)];
    g.globalAlpha = 0.55;
    g.fillRect(r() * GROUND_PX, r() * GROUND_PX, 60 + r() * 220, 40 + r() * 180);
  }
  g.globalAlpha = 1;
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
    fill(d.areas.field, "#b3b48e");
    fill(d.areas.green, "#879a6c");
    fill(d.areas.paved, "#b9b8b2");
    fill(d.areas.water, "#6f8e9b");
    g.strokeStyle = "#6f8e9b";
    g.lineCap = "round";
    g.lineJoin = "round";
    for (const w of d.water) ((g.lineWidth = Math.max(2, w.w * S)), linePath(g, w.p), g.stroke());
    trees(g, 260, 5, "#5f7650", (x, y) => Math.abs(x - C0) < 110 && Math.abs(y - C0) < 100);
    // Roads: a darker edge under a lighter deck.
    for (const pass of [0, 1]) {
      for (const road of d.roads) {
        const w = road.w * S;
        g.strokeStyle = pass ? (road.w >= 8 ? "#d6d3cc" : "#cbc8c0") : "rgba(60,60,55,0.35)";
        g.lineWidth = pass ? w : w + 2;
        for (const l of road.lines) (linePath(g, l), g.stroke());
      }
    }
    g.strokeStyle = "#7d7a74";
    g.lineWidth = 2;
    g.setLineDash([3, 2]);
    for (const l of d.rail) (linePath(g, l), g.stroke());
    g.setLineDash([]);
    // Warehouses: big pale roofs with their shadows.
    for (const b of d.buildings) {
      g.save();
      g.translate(3, 4);
      g.fillStyle = "rgba(25,30,35,0.25)";
      polyPath(g, b.p);
      g.fill();
      g.restore();
      g.fillStyle = b.h > 8 ? "#dcdcd8" : "#d2d1cc";
      polyPath(g, b.p);
      g.fill();
      g.strokeStyle = "rgba(0,0,0,0.12)";
      g.lineWidth = 1;
      g.stroke();
    }
  }
  // The campus, in the twin's own layout.
  const slab = (x0: number, z0: number, x1: number, z1: number, color: string) => {
    g.fillStyle = color;
    g.fillRect(px(x1), py(z1), (x1 - x0) * S, (z1 - z0) * S);
  };
  slab(-62, -50, 62, 50, "#c5c4bd");
  slab(TRUCK_YARD[0], TRUCK_YARD[1], TRUCK_YARD[2], TRUCK_YARD[3], "#b3b2ab");
  for (const z of ZONES) {
    const [x0, z0, x1, z1] = z.bounds;
    const x = px(x1), y = py(z1), w = (x1 - x0) * S, h = (z1 - z0) * S;
    if (z.id === "GH") glassRoof(g, x, y, w, h, { ridge: 3.2, vertical: true, tint: "#dde7e9" });
    else if (z.id === "UTIL") {
      g.fillStyle = "#bdbcb5";
      g.fillRect(x, y, w, h);
      const tanks: [number, number, number][] = [[-50, -40, 4], [-42, -40, 2.4], [-36, -38, 2.4], [-30, -42, 2.4], [-23, -40, 6]];
      for (const [tx, tz, rad] of tanks) {
        g.fillStyle = "rgba(0,0,0,0.2)";
        g.beginPath();
        g.arc(px(tx) + 2, py(tz) + 3, rad * S, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = rad > 5 ? "#9db4c4" : "#e5e7e6";
        g.beginPath();
        g.arc(px(tx), py(tz), rad * S, 0, Math.PI * 2);
        g.fill();
      }
    } else flatRoof(g, x, y, w, h, z.id === "COLD" ? "#e9ebeb" : "#e2e2de", true, z.hotkey.charCodeAt(0));
  }
  // Reefer trucks in the yard.
  for (let i = 0; i < 3; i++) {
    g.fillStyle = "#f2f2f0";
    g.fillRect(px(45 + i * 5), py(45), 2.6 * S, 12 * S);
  }
}

/* ------------------------------------------------------------------ */
/* Salinas: valley row crops around a glasshouse range                  */
/* ------------------------------------------------------------------ */

function paintSalinas(g: CanvasRenderingContext2D) {
  const r = rng(23);
  g.fillStyle = "#b19a78";
  g.fillRect(0, 0, GROUND_PX, GROUND_PX);
  g.save();
  g.translate(C0, C0);
  g.rotate(-0.38);
  const crops = [
    { base: "#6f8f4c", row: "#5c7a3e" }, // lettuce
    { base: "#86a35a", row: "#6e8b47" }, // celery
    { base: "#a98e6b", row: "#957b59" }, // bare, listed beds
    { base: "#9a9ea0", row: "#c9cdcf" }, // strawberries under plastic
    { base: "#5d7d45", row: "#4c6a38" }, // broccoli
    { base: "#bca37f", row: "#a88f6b" }, // fallow
  ];
  // Field blocks on a farm-road grid.
  const span = 2600;
  for (let by = -span / 2; by < span / 2; by += 230) {
    for (let bx = -span / 2; bx < span / 2; bx += 330) {
      const split = r() < 0.5 ? 1 : 2;
      for (let s = 0; s < split; s++) {
        const w = 320 / split - 6;
        const x = bx + s * (320 / split);
        const crop = crops[Math.floor(r() * crops.length)];
        g.fillStyle = crop.base;
        g.fillRect(x, by, w, 222);
        g.strokeStyle = crop.row;
        g.lineWidth = 1.2;
        g.beginPath();
        const along = r() < 0.7;
        if (along) for (let i = by + 2; i < by + 222; i += 3) (g.moveTo(x, i), g.lineTo(x + w, i));
        else for (let i = x + 2; i < x + w; i += 3) (g.moveTo(i, by), g.lineTo(i, by + 222));
        g.stroke();
      }
    }
  }
  // Farm roads.
  g.fillStyle = "#c8b896";
  for (let by = -span / 2; by < span / 2; by += 230) g.fillRect(-span / 2, by - 8, span, 6);
  g.restore();
  // US-101 sweeping across, and the Salinas River's willows.
  g.strokeStyle = "rgba(50,45,40,0.35)";
  g.lineWidth = 20;
  g.beginPath();
  g.moveTo(-100, 300);
  g.bezierCurveTo(700, 520, 1300, 1500, 2200, 1750);
  g.stroke();
  g.strokeStyle = "#cfcac0";
  g.lineWidth = 16;
  g.stroke();
  g.strokeStyle = "rgba(255,255,255,0.6)";
  g.lineWidth = 1;
  g.setLineDash([6, 8]);
  g.stroke();
  g.setLineDash([]);
  g.strokeStyle = "#6f7e5a";
  g.lineWidth = 34;
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(2100, -40);
  g.bezierCurveTo(1700, 600, 1900, 1200, 1500, 2100);
  g.stroke();
  trees(g, 90, 9, "#55693f", (x, y) => Math.abs(x - C0) < 260 && Math.abs(y - C0) < 240);
  // The glasshouse range: two big blocks, a packhouse and a yard.
  g.fillStyle = "#bdb5a5";
  g.fillRect(C0 - 250, C0 - 220, 500, 440);
  glassRoof(g, C0 - 235, C0 - 205, 220, 260, { ridge: 4, vertical: true });
  glassRoof(g, C0 + 15, C0 - 205, 220, 260, { ridge: 4, vertical: true });
  flatRoof(g, C0 - 235, C0 + 75, 300, 90, "#e6e5e1", true, 4);
  // Stock tanks and a reservoir.
  g.fillStyle = "#7c98a6";
  g.fillRect(C0 + 95, C0 + 80, 140, 70);
  g.strokeStyle = "#9a948a";
  g.strokeRect(C0 + 95, C0 + 80, 140, 70);
  for (let i = 0; i < 4; i++) {
    g.fillStyle = "#e7e8e7";
    g.beginPath();
    g.arc(C0 + 110 + i * 34, C0 + 180, 10, 0, Math.PI * 2);
    g.fill();
  }
}

/* ------------------------------------------------------------------ */
/* Leamington: greenhouse district, a light snow on the ground          */
/* ------------------------------------------------------------------ */

function paintLeamington(g: CanvasRenderingContext2D) {
  const r = rng(41);
  g.fillStyle = "#dfe3e6";
  g.fillRect(0, 0, GROUND_PX, GROUND_PX);
  // Snow-dusted fields: furrows showing through.
  for (let i = 0; i < 70; i++) {
    const x = r() * GROUND_PX, y = r() * GROUND_PX, w = 150 + r() * 300, h = 120 + r() * 260;
    g.fillStyle = r() < 0.5 ? "#d3d8db" : "#e9ecee";
    g.fillRect(x, y, w, h);
    g.strokeStyle = "rgba(120,110,100,0.18)";
    g.lineWidth = 1;
    g.beginPath();
    for (let j = y + 3; j < y + h; j += 4) (g.moveTo(x, j), g.lineTo(x + w, j));
    g.stroke();
  }
  // Concession roads on a grid, slushy grey.
  g.fillStyle = "#9da3a7";
  for (let y = 120; y < GROUND_PX; y += 520) g.fillRect(0, y, GROUND_PX, 10);
  for (let x = 260; x < GROUND_PX; x += 640) g.fillRect(x, 0, 10, GROUND_PX);
  // Greenhouse ranges, the region's signature.
  for (let i = 0; i < 46; i++) {
    const w = 90 + r() * 260, h = 70 + r() * 200;
    const x = r() * (GROUND_PX - w), y = r() * (GROUND_PX - h);
    if (Math.abs(x + w / 2 - C0) < 260 && Math.abs(y + h / 2 - C0) < 230) continue;
    glassRoof(g, x, y, w, h, { ridge: 3.5, vertical: r() < 0.5, tint: "#e8eef1" });
  }
  trees(g, 120, 13, "#4f5a4c", (x, y) => Math.abs(x - C0) < 220 && Math.abs(y - C0) < 200);
  // The vertical farm: one big insulated box, a seeding glasshouse, a cold-store and a ploughed lot.
  g.fillStyle = "#b9bec2";
  g.fillRect(C0 - 200, C0 - 170, 400, 340);
  flatRoof(g, C0 - 180, C0 - 150, 230, 180, "#f1f2f3", true, 8);
  glassRoof(g, C0 + 70, C0 - 150, 110, 120, { ridge: 3, tint: "#e6edf0" });
  flatRoof(g, C0 - 180, C0 + 50, 150, 90, "#eceeef", true, 3);
  // Trucks and a few cars in the lot.
  for (let i = 0; i < 14; i++) {
    g.fillStyle = ["#4b5563", "#9aa3ad", "#2f3b48", "#d7dbdf"][i % 4];
    g.fillRect(C0 + 10 + (i % 7) * 16, C0 + 70 + Math.floor(i / 7) * 30, 7, 13);
  }
}
