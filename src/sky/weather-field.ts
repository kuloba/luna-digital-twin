import type { FeatureCollection, MultiPolygon } from "geojson";

/**
 * The observed weather over all the sites at once, as data for the map: the GOES longwave infrared (where
 * the cloud is, and roughly how tall) and the MRMS base reflectivity mosaic (where it is raining or snowing,
 * and how hard), both from NOAA nowCOAST, keyless, straight from the browser.
 *
 * One Web Mercator image of the whole region (so it sits on the map exactly), decoded to two 0–1 fields and
 * contoured into nested bands in a worker. Bands are vectors, so they stay crisp at every zoom, and they read
 * as weather data in the map's own drawing language rather than as a picture laid over it.
 */

const NOWCOAST = "https://nowcoast.noaa.gov/geoserver/observations";

/** The region: the lower 48 west to east, and southern Canada, which covers every site. */
const W = -128.5;
const E = -72;
const S = 29;
const N = 54;
const R = 6378137;
const mx = (lon: number) => (R * lon * Math.PI) / 180;
const my = (lat: number) => R * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const X0 = mx(W);
const X1 = mx(E);
const Y0 = my(S);
const Y1 = my(N);
const PX_W = 2400;
const PX_H = Math.round((PX_W * (Y1 - Y0)) / (X1 - X0));

export const REGION = { X0, X1, Y0, Y1, w: PX_W, h: PX_H };

export interface WeatherField {
  clouds: FeatureCollection<MultiPolygon, { t: number }>;
  radar: FeatureCollection<MultiPolygon, { t: number; snow: number }>;
  cloudsAt?: string;
  radarAt?: string;
}

function wms(path: string, layer: string, time?: string) {
  const q = new URLSearchParams({
    service: "WMS",
    version: "1.1.1",
    request: "GetMap",
    layers: layer,
    styles: "",
    srs: "EPSG:3857",
    bbox: [X0, Y0, X1, Y1].map((v) => v.toFixed(1)).join(","),
    width: String(PX_W),
    height: String(PX_H),
    format: "image/png",
    transparent: "true",
  });
  // nowCOAST keeps six hours of scans and snaps a requested time to the nearest one.
  if (time) q.set("time", time);
  return `${NOWCOAST}/${path}/ows?${q}`;
}

async function pixels(url: string, signal?: AbortSignal) {
  const r = await fetch(url, { mode: "cors", signal });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  const b = await createImageBitmap(await r.blob());
  const c = document.createElement("canvas");
  c.width = PX_W;
  c.height = PX_H;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(b, 0, 0, PX_W, PX_H);
  b.close();
  return g.getImageData(0, 0, PX_W, PX_H).data;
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
  const min = Math.min(r, g, b);
  // Grey is the mosaic's no-coverage and clutter wash, not rain.
  if (max - min < 40) return 0;
  const d = max - min;
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60;
  if (h < 0) h += 360;
  if (h >= 160 && h < 200) return 0.18;
  if (h >= 200 && h < 260) return 0.32;
  if (h >= 75 && h < 160) return 0.5;
  if (h >= 45 && h < 75) return 0.68;
  if (h >= 15 && h < 45) return 0.82;
  if (h < 15 || h >= 330) return 0.92;
  return 1;
}

/** Infrared brightness (0–1) to cloud cover: cold, high cloud bright; warm ground dark. */
const irCover = (v: number) => {
  const t = Math.min(1, Math.max(0, (v - 0.5) / (0.8 - 0.5)));
  return t * t * (3 - 2 * t);
};

let worker: Worker | undefined;
let seq = 0;
const waiting = new Map<number, (f: Omit<WeatherField, "cloudsAt" | "radarAt">) => void>();

function contour(cover: Float32Array, precip: Float32Array, cold: Uint8Array) {
  worker ??= (() => {
    const w = new Worker(new URL("./contour.worker.ts", import.meta.url), { type: "module" });
    w.onmessage = (e: MessageEvent<{ id: number } & Omit<WeatherField, "cloudsAt" | "radarAt">>) => {
      const { id, ...f } = e.data;
      waiting.get(id)?.(f);
      waiting.delete(id);
    };
    return w;
  })();
  const id = ++seq;
  return new Promise<Omit<WeatherField, "cloudsAt" | "radarAt">>((res) => {
    waiting.set(id, res);
    worker!.postMessage({ id, w: PX_W, h: PX_H, region: REGION, cover, precip, cold }, [cover.buffer, precip.buffer, cold.buffer]);
  });
}

/**
 * The weather field now, or with `at` (ISO) the scans nearest that time (for the weather control's history).
 * `snowAt` says, for a pixel, whether what falls there is snow (from the sites' own readings).
 */
export async function weatherField(signal?: AbortSignal, at?: string, snowAt?: (lon: number, lat: number) => boolean): Promise<WeatherField> {
  const [ir, radar, cloudsAt, radarAt] = await Promise.all([
    pixels(wms("satellite", "goes_longwave_imagery", at), signal),
    pixels(wms("weather_radar", "conus_base_reflectivity_mosaic", at), signal).catch(() => undefined),
    at ? Promise.resolve(at) : latest("satellite", "goes_longwave_imagery", signal),
    at ? Promise.resolve(at) : latest("weather_radar", "conus_base_reflectivity_mosaic", signal),
  ]);
  const n = PX_W * PX_H;
  const cover = new Float32Array(n);
  const precip = new Float32Array(n);
  const cold = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const k = i * 4;
    cover[i] = ir[k + 3] > 40 ? irCover(Math.max(ir[k], ir[k + 1], ir[k + 2]) / 255) : 0;
    precip[i] = radar ? reflectivity(radar[k], radar[k + 1], radar[k + 2], radar[k + 3]) : 0;
  }
  // Where the sites report snow, the precipitation around them is drawn as snow.
  if (snowAt) {
    const step = 16;
    for (let y = 0; y < PX_H; y += step)
      for (let x = 0; x < PX_W; x += step) {
        const lon = ((X0 + ((x + step / 2) / PX_W) * (X1 - X0)) / R) * (180 / Math.PI);
        const myv = Y1 - ((y + step / 2) / PX_H) * (Y1 - Y0);
        const lat = (2 * Math.atan(Math.exp(myv / R)) - Math.PI / 2) * (180 / Math.PI);
        if (!snowAt(lon, lat)) continue;
        for (let yy = y; yy < Math.min(PX_H, y + step); yy++) cold.fill(1, yy * PX_W + x, yy * PX_W + Math.min(PX_W, x + step));
      }
  }
  if (signal?.aborted) throw new DOMException("aborted", "AbortError");
  const f = await contour(cover, precip, cold);
  return { ...f, cloudsAt, radarAt };
}

/** History steps for the weather control: every `stepMin` minutes back over `hours`, oldest first (ISO, on the minute). */
export function historyTimes(now = Date.now(), hours = 3, stepMin = 15): string[] {
  const step = stepMin * 60_000;
  // Back off a scan's worth, so the newest step is one nowCOAST already has.
  const last = Math.floor((now - 6 * 60_000) / step) * step;
  const n = Math.round((hours * 60) / stepMin);
  return Array.from({ length: n }, (_, i) => new Date(last - (n - 1 - i) * step).toISOString().replace(/\.\d+Z$/, "Z"));
}
