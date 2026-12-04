import type { Site } from "@/sim/sites";

/**
 * The real world under and around each site, all of it keyless and fetched
 * straight from the browser, the way God's Eye View (MIT,
 * github.com/bilawalsidhu/gods-eye-view) builds its globe:
 *
 *  - Ground: Esri World Imagery, the classic keyless ArcGIS Online tile
 *    service. Ten tiers per site, each a 1024 px square centred on the
 *    site: every zoom level from 6 to 12, which is the range the high
 *    overview looks across (a few hundred metres a pixel at the horizon, about
 *    a hundred under the camera), then every other one down to 18 for the
 *    descent, so the sky shader can always sample the sharpest tier that
 *    covers a point. Attribution: "Powered by Esri" and the
 *    service's credit line, shown whenever the imagery is (see CREDITS).
 *  - Clouds: NOAA nowCOAST GOES-East/West band 14 longwave infrared, the
 *    latest five-minute scan. Cold (high) cloud is bright, warm ground is
 *    dark, so brightness is both where cloud is and roughly how tall it
 *    stands. Keyed into cloud cover with a brightness ramp, as God's Eye View
 *    keys its "Clouds only" view.
 *  - Precipitation: NOAA MRMS base reflectivity mosaic (about 1 km, four
 *    minutes), decoded from nowCOAST's colour ramp back to a 0–1 intensity.
 *
 * Coordinates: the sky works in metres from the site (x east, z south). A
 * square in Web Mercator pixels centred on the site is a square in ground
 * metres to about 1 % across the city and a few percent at the hazy edge of
 * the 170 km overview, so each image maps to the ground as uv = 0.5 + (x, z) / extent.
 */

export const CREDITS = {
  esri: "Imagery: Powered by Esri · Esri, Vantor, Earthstar Geographics, and the GIS User Community",
  noaa: "Clouds and radar: NOAA nowCOAST (GOES, NWS/OAR MRMS)",
  meteo: "Readings: Open-Meteo (CC BY 4.0)",
};

const ESRI = "https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile";
const NOWCOAST = "https://nowcoast.noaa.gov/geoserver/observations";

/** Imagery tiers, coarse to fine. Each is TIER_PX square. */
export const TIER_ZOOMS = [6, 7, 8, 9, 10, 11, 12, 14, 16, 18] as const;
export const TIER_PX = 1024;

/** Ground metres per Web Mercator pixel at a latitude and zoom. */
export const metresPerPx = (lat: number, z: number) => (156543.03392 * Math.cos((lat * Math.PI) / 180)) / 2 ** z;

/** Edge length (m) of each imagery tier for a site. */
export const tierExtents = (lat: number) => TIER_ZOOMS.map((z) => TIER_PX * metresPerPx(lat, z));

function mercPx(lat: number, lon: number, z: number) {
  const n = 256 * 2 ** z;
  const s = Math.sin((lat * Math.PI) / 180);
  return { x: ((lon + 180) / 360) * n, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n };
}

/** A small pool so a tier's 25 tiles don't open 25 sockets at once. */
async function pool<T>(jobs: (() => Promise<T>)[], n: number) {
  let i = 0;
  const run = async () => {
    while (i < jobs.length) await jobs[i++]();
  };
  await Promise.all(Array.from({ length: Math.min(n, jobs.length) }, run));
}

async function bitmap(url: string, signal?: AbortSignal) {
  const r = await fetch(url, { mode: "cors", signal });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return createImageBitmap(await r.blob());
}

/**
 * Stitch one imagery tier: the tiles around the site at zoom z, cropped to a TIER_PX square centred on it.
 * Missing tiles leave a hole (transparent), which the shader fills from the next tier out.
 */
export async function imageryTier(site: Pick<Site, "lat" | "lon">, z: number, signal?: AbortSignal): Promise<HTMLCanvasElement> {
  const c = document.createElement("canvas");
  c.width = c.height = TIER_PX;
  const g = c.getContext("2d")!;
  const p = mercPx(site.lat, site.lon, z);
  const x0 = p.x - TIER_PX / 2;
  const y0 = p.y - TIER_PX / 2;
  const jobs: (() => Promise<void>)[] = [];
  for (let ty = Math.floor(y0 / 256); ty <= Math.floor((y0 + TIER_PX) / 256); ty++)
    for (let tx = Math.floor(x0 / 256); tx <= Math.floor((x0 + TIER_PX) / 256); tx++)
      jobs.push(async () => {
        try {
          const b = await bitmap(`${ESRI}/${z}/${ty}/${tx}`, signal);
          g.drawImage(b, Math.round(tx * 256 - x0), Math.round(ty * 256 - y0));
          b.close();
        } catch (err) {
          if (signal?.aborted) throw err;
        }
      });
  await pool(jobs, 6);
  return c;
}

/* ------------------------------------------------------------------ */
/* Observed weather                                                     */
/* ------------------------------------------------------------------ */

/** Half the side (m) of the square of observed weather fetched around each site. */
export const OBS_HALF_M = 600_000;
const OBS_PX = 1024;

export interface Observed {
  /** R: infrared brightness 0–255 (cold cloud bright). G: precipitation intensity 0–255. A: 255 where the infrared has data. */
  px: Uint8Array;
  n: number;
  /** Edge length (m). */
  extent: number;
  /** Observation times (ISO), as the service advertises them. */
  cloudsAt?: string;
  radarAt?: string;
  /** Around the site itself (a 3 km disc): cloud cover 0–1 and precipitation intensity 0–1. */
  here: { cover: number; precip: number };
}

function bbox(site: Pick<Site, "lat" | "lon">) {
  const dLat = OBS_HALF_M / 111_320;
  const dLon = OBS_HALF_M / (111_320 * Math.cos((site.lat * Math.PI) / 180));
  return [site.lon - dLon, site.lat - dLat, site.lon + dLon, site.lat + dLat].map((v) => v.toFixed(5)).join(",");
}

function wms(path: string, layer: string, site: Pick<Site, "lat" | "lon">, time?: string) {
  const q = new URLSearchParams({
    service: "WMS",
    version: "1.1.1",
    request: "GetMap",
    layers: layer,
    styles: "",
    srs: "EPSG:4326",
    bbox: bbox(site),
    width: String(OBS_PX),
    height: String(OBS_PX),
    format: "image/png",
    transparent: "true",
  });
  // nowCOAST keeps six hours of scans and snaps a requested time to the nearest one (nearestValue="1").
  if (time) q.set("time", time);
  return `${NOWCOAST}/${path}/ows?${q}`;
}

async function pixels(url: string, signal?: AbortSignal) {
  const b = await bitmap(url, signal);
  const c = document.createElement("canvas");
  c.width = c.height = OBS_PX;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(b, 0, 0, OBS_PX, OBS_PX);
  b.close();
  return g.getImageData(0, 0, OBS_PX, OBS_PX).data;
}

/** The latest advertised time of a WMS layer (its time dimension), or undefined. */
async function latest(path: string, layer: string, signal?: AbortSignal) {
  try {
    const r = await fetch(`${NOWCOAST}/${path}/ows?service=WMS&version=1.1.1&request=GetCapabilities`, { signal });
    const t = await r.text();
    const i = t.indexOf(`<Name>${layer}</Name>`);
    if (i < 0) return undefined;
    const m = /<Extent name="time"[^>]*>([^<]*)</.exec(t.slice(i));
    return m?.[1].split(",").pop()?.trim();
  } catch {
    return undefined;
  }
}

/**
 * nowCOAST's reflectivity ramp back to a 0–1 intensity: light returns are cyan and pale blue, moderate rain
 * deep blue to green, heavy rain yellow, then orange and red, then magenta. Transparent is none.
 */
function reflectivity(r: number, g: number, b: number, a: number) {
  if (a < 40) return 0;
  const max = Math.max(r, g, b);
  if (max < 30) return 0;
  // Hue in degrees.
  const min = Math.min(r, g, b);
  // Grey is the mosaic's no-coverage and clutter wash, not rain.
  if (max - min < 40) return 0;
  const d = max - min;
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60;
  if (h < 0) h += 360;
  if (h >= 160 && h < 200) return 0.18; // cyan
  if (h >= 200 && h < 260) return 0.32; // blue
  if (h >= 75 && h < 160) return 0.5; // green
  if (h >= 45 && h < 75) return 0.68; // yellow
  if (h >= 15 && h < 45) return 0.82; // orange
  if (h < 15 || h >= 330) return 0.92; // red
  return 1; // magenta and violet
}

/** Infrared brightness (0–1) to cloud cover, the same ramp the shader uses. */
export const irCover = (v: number) => {
  const t = Math.min(1, Math.max(0, (v - 0.56) / (0.8 - 0.56)));
  return t * t * (3 - 2 * t);
};

/**
 * The observed weather around a site: the latest scans, or with `at` (ISO) the scans nearest that time, for
 * the weather control's history (nowCOAST keeps six hours).
 */
export async function observed(site: Pick<Site, "lat" | "lon">, signal?: AbortSignal, at?: string): Promise<Observed> {
  const [ir, radar, cloudsAt, radarAt] = await Promise.all([
    pixels(wms("satellite", "goes_longwave_imagery", site, at), signal),
    pixels(wms("weather_radar", "conus_base_reflectivity_mosaic", site, at), signal).catch(() => undefined),
    at ? Promise.resolve(at) : latest("satellite", "goes_longwave_imagery", signal),
    at ? Promise.resolve(at) : latest("weather_radar", "conus_base_reflectivity_mosaic", signal),
  ]);
  const n = OBS_PX;
  const px = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    const k = i * 4;
    px[k] = Math.max(ir[k], ir[k + 1], ir[k + 2]);
    px[k + 1] = radar ? Math.round(255 * reflectivity(radar[k], radar[k + 1], radar[k + 2], radar[k + 3])) : 0;
    px[k + 3] = ir[k + 3] > 40 ? 255 : 0;
  }
  // The mosaic arrives as hard-edged ~1 km cells, which read as blocks from high up: soften the precipitation
  // channel (two box passes, about 2 km) so it reads as rain bands, not pixels.
  blurChannel(px, n, 1, 2);
  blurChannel(px, n, 1, 2);
  // The site itself: the mean over a 3 km disc.
  const extent = OBS_HALF_M * 2;
  const r = Math.max(1, Math.round((1500 / extent) * n));
  let cov = 0;
  let pre = 0;
  let cnt = 0;
  for (let y = -r; y <= r; y++)
    for (let x = -r; x <= r; x++) {
      if (x * x + y * y > r * r) continue;
      const k = ((n / 2 + y) * n + n / 2 + x) * 4;
      if (!px[k + 3]) continue;
      cov += irCover(px[k] / 255);
      pre += px[k + 1] / 255;
      cnt++;
    }
  return { px, n, extent, cloudsAt, radarAt, here: { cover: cnt ? cov / cnt : 0, precip: cnt ? pre / cnt : 0 } };
}

/** Separable box blur, radius r, of one channel of an n x n RGBA buffer, in place. */
function blurChannel(px: Uint8Array, n: number, ch: number, r: number) {
  const tmp = new Float32Array(n * n);
  const w = 2 * r + 1;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += px[(y * n + Math.min(n - 1, Math.max(0, x + k))) * 4 + ch];
      tmp[y * n + x] = s / w;
    }
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += tmp[Math.min(n - 1, Math.max(0, y + k)) * n + x];
      px[(y * n + x) * 4 + ch] = Math.round(s / w);
    }
}

/** History steps for the weather control: every `stepMin` minutes back over `hours`, oldest first (ISO, on the minute). */
export function historyTimes(now = Date.now(), hours = 3, stepMin = 15): string[] {
  const step = stepMin * 60_000;
  // Back off a scan's worth, so the newest step is one nowCOAST already has.
  const last = Math.floor((now - 6 * 60_000) / step) * step;
  const n = Math.round((hours * 60) / stepMin);
  return Array.from({ length: n }, (_, i) => new Date(last - (n - 1 - i) * step).toISOString().replace(/\.\d+Z$/, "Z"));
}
