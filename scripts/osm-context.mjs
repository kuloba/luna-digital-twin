#!/usr/bin/env node
/**
 * Site context generator: turns OpenStreetMap data around a customer site into
 * a small JSON file the twin draws as a low-fidelity map around the plinth
 * (roads, rail, building blocks, fields, water). Same command for every site.
 *
 *   node scripts/osm-context.mjs --site kent --lat 47.41166 --lon -122.24609 \
 *        [--radius 650] [--rotate 0] [--clear 70,56] [--in raw.json]
 *
 * --lat/--lon   the centre of the campus footprint (the plinth's centre).
 * --rotate      degrees clockwise to turn the map so the site's own grid lines
 *               up with the twin's axes (+x east, +z south at 0).
 * --clear       half-width,half-depth in metres around the centre where real
 *               buildings are dropped, so the twin's own campus stands there.
 * --in          read a saved Overpass response instead of querying the API.
 *
 * Data: © OpenStreetMap contributors, ODbL 1.0. Attribution ships in the file
 * and is shown in the twin. Map tiles from Google or Mapbox are not used: their
 * terms do not allow extracting geometry like this; OSM's licence does.
 * Writes public/context/<site>.json. Typical output is 40–120 kB.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const OVERPASS = "https://overpass-api.de/api/interpreter";

export function overpassQuery(lat, lon, radius) {
  const dLat = radius / 110540;
  const dLon = radius / (111320 * Math.cos((lat * Math.PI) / 180));
  const bb = `${(lat - dLat).toFixed(6)},${(lon - dLon).toFixed(6)},${(lat + dLat).toFixed(6)},${(lon + dLon).toFixed(6)}`;
  const kinds = ['highway', 'building', 'landuse', 'natural', 'waterway', 'leisure', 'railway', 'amenity"="parking'];
  return `[out:json][timeout:90];(${kinds.map((k) => `way["${k}"](${bb});`).join("")});out tags geom;`;
}

/** Road classes → ribbon width (m). Footpaths and cycleways are left out at this fidelity. */
const ROAD_W = { motorway: 16, trunk: 14, primary: 12, secondary: 10, tertiary: 9, unclassified: 7, residential: 7, living_street: 6, service: 4, track: 3 };
const AREA = {
  water: (t) => t.natural === "water" || t.landuse === "reservoir" || t.landuse === "basin",
  green: (t) => ["wood", "scrub", "wetland", "grassland", "heath"].includes(t.natural) || ["park", "nature_reserve", "garden", "pitch", "dog_park", "playground"].includes(t.leisure) || ["forest", "grass", "meadow", "recreation_ground", "village_green"].includes(t.landuse),
  field: (t) => ["farmland", "farmyard", "orchard", "vineyard", "greenhouse_horticulture", "plant_nursery", "allotments"].includes(t.landuse),
  paved: (t) => t.amenity === "parking" || ["industrial", "commercial", "retail", "railway", "construction", "brownfield"].includes(t.landuse),
};

/**
 * Pure transform from an Overpass JSON response to the twin's context format.
 * Coordinates become metres on the twin's ground (+x east, +z south), rounded
 * to 1 m and simplified, then clipped to a square of `radius`.
 */
export function buildContext(osm, { site, lat, lon, radius = 650, rotate = 0, clear = [70, 56] }) {
  const kx = 111320 * Math.cos((lat * Math.PI) / 180);
  const kz = 110540;
  const a = (rotate * Math.PI) / 180;
  const ca = Math.cos(a), sa = Math.sin(a);
  const r2 = (v) => Math.round(v);
  const proj = (g) =>
    g.map(({ lat: la, lon: lo }) => {
      const x = (lo - lon) * kx;
      const z = -(la - lat) * kz;
      return [r2(x * ca - z * sa), r2(x * sa + z * ca)];
    });
  const inside = ([x, z], pad = 0) => Math.abs(x) <= radius + pad && Math.abs(z) <= radius + pad;
  const inClear = ([x, z]) => Math.abs(x) < clear[0] && Math.abs(z) < clear[1];
  const simplify = (pts, eps) => {
    if (pts.length < 3) return pts;
    const keep = new Uint8Array(pts.length);
    keep[0] = keep[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [i, j] = stack.pop();
      const [ax, az] = pts[i], [bx, bz] = pts[j];
      const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1;
      let best = -1, bi = -1;
      for (let k = i + 1; k < j; k++) {
        const d = Math.abs((pts[k][0] - ax) * dz - (pts[k][1] - az) * dx) / L;
        if (d > best) (best = d), (bi = k);
      }
      if (best > eps) (keep[bi] = 1), stack.push([i, bi], [bi, j]);
    }
    return pts.filter((_, k) => keep[k]);
  };
  /** Rings: drop the closing point and simplify the two halves either side of the point farthest from the start. */
  const simplifyRing = (pts, eps) => {
    const r = pts.slice(0, -1);
    if (r.length < 4) return r;
    let k = 1, best = 0;
    r.forEach(([x, z], i) => {
      const d = Math.hypot(x - r[0][0], z - r[0][1]);
      if (d > best) (best = d), (k = i);
    });
    return [...simplify(r.slice(0, k + 1), eps).slice(0, -1), ...simplify([...r.slice(k), r[0]], eps).slice(0, -1)];
  };
  const flat = (pts) => pts.flat();
  const roads = {}, rail = [], water = [], buildings = [];
  const areas = { water: [], green: [], field: [], paved: [] };

  for (const e of osm.elements ?? []) {
    if (e.type !== "way" || !e.geometry?.length) continue;
    const t = e.tags ?? {};
    let pts = proj(e.geometry);
    if (!pts.some((p) => inside(p, 40))) continue;
    const g0 = e.geometry[0], g1 = e.geometry[e.geometry.length - 1];
    const closed = e.geometry.length > 3 && g0.lat === g1.lat && g0.lon === g1.lon;

    if (t.building) {
      if (!closed || pts.some(inClear)) continue;
      const ring = simplifyRing(pts, 1);
      let a2 = 0;
      ring.forEach(([x, z], i) => { const [x2, z2] = ring[(i + 1) % ring.length]; a2 += x * z2 - x2 * z; });
      if (Math.abs(a2) / 2 < 80) continue; // sheds and kiosks are noise at this scale
      const lv = parseFloat(t["building:levels"]);
      const h = parseFloat(t.height) || (lv ? lv * 3.6 : 0) || 7;
      buildings.push({ h: Math.round(Math.min(h, 40)), p: flat(ring) });
    } else if (t.highway && ROAD_W[t.highway] && t.area !== "yes") {
      if (t.highway === "service" && /parking_aisle|drive-through/.test(t.service ?? "")) continue;
      (roads[t.highway] ??= []).push(flat(simplify(pts, 1)));
    } else if (t.railway === "rail" || t.railway === "spur" || t.railway === "siding") {
      rail.push(flat(simplify(pts, 1)));
    } else if (t.waterway && !closed) {
      water.push({ w: t.waterway === "river" ? 14 : t.waterway === "canal" ? 8 : 2.5, p: flat(simplify(pts, 1)) });
    } else if (closed) {
      const kind = Object.keys(AREA).find((k) => AREA[k](t));
      if (kind) {
        const ring = simplifyRing(pts, 2);
        if (ring.length >= 3) areas[kind].push(flat(ring));
      }
    }
  }
  return {
    site,
    center: [lat, lon],
    rotate,
    radius,
    clear,
    generated: new Date().toISOString().slice(0, 10),
    attribution: "© OpenStreetMap contributors (ODbL)",
    roads: Object.entries(roads).map(([k, lines]) => ({ k, w: ROAD_W[k], lines })),
    rail,
    water,
    areas,
    buildings,
  };
}

function args(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) if (argv[i].startsWith("--")) o[argv[i].slice(2)] = argv[i + 1]?.startsWith("--") ? true : argv[++i];
  return o;
}

async function main() {
  const o = args(process.argv.slice(2));
  if (!o.site || !o.lat || !o.lon) {
    console.error("usage: node scripts/osm-context.mjs --site <id> --lat <deg> --lon <deg> [--radius 650] [--rotate 0] [--clear 70,56] [--in raw.json]");
    process.exit(1);
  }
  const opts = {
    site: o.site,
    lat: +o.lat,
    lon: +o.lon,
    radius: +(o.radius ?? 650),
    rotate: +(o.rotate ?? 0),
    clear: (o.clear ?? "70,56").split(",").map(Number),
  };
  let osm;
  if (o.in) osm = JSON.parse(readFileSync(o.in, "utf8"));
  else {
    const res = await fetch(OVERPASS, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "luna-digital-twin-context/1.0" },
      body: "data=" + encodeURIComponent(overpassQuery(opts.lat, opts.lon, opts.radius + 60)),
    });
    if (!res.ok) throw new Error(`Overpass ${res.status}: ${(await res.text()).slice(0, 200)}`);
    osm = await res.json();
  }
  const ctx = buildContext(osm, opts);
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const out = resolve(root, "public/context", `${opts.site}.json`);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(ctx));
  const n = (a) => a.length;
  console.log(`${out}: ${n(ctx.buildings)} buildings, ${ctx.roads.reduce((s, r) => s + n(r.lines), 0)} roads, ${n(ctx.rail)} rail, ${Object.values(ctx.areas).reduce((s, a) => s + n(a), 0)} areas, ${(JSON.stringify(ctx).length / 1024).toFixed(0)} kB`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => (console.error(e), process.exit(1)));
