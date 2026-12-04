/// <reference lib="webworker" />
import { contours } from "d3-contour";

/**
 * Contours the weather fields into nested bands, off the main thread. Each band is every place at or above a
 * threshold, so stacking them with a little opacity each draws thicker cloud and heavier rain darker, the way a
 * contour map shades height.
 */

const CLOUD_T = [0.12, 0.3, 0.5, 0.7, 0.88];
const RAIN_T = [0.1, 0.26, 0.45, 0.64, 0.82];

interface Msg {
  id: number;
  w: number;
  h: number;
  region: { X0: number; X1: number; Y0: number; Y1: number };
  cover: Float32Array;
  precip: Float32Array;
  cold: Uint8Array;
}

/** Box-filter downsample by `f`, then a separable box blur of radius `r`. */
function prep(src: Float32Array, w: number, h: number, f: number, r: number) {
  const W = Math.floor(w / f);
  const H = Math.floor(h / f);
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let s = 0;
      for (let j = 0; j < f; j++) for (let i = 0; i < f; i++) s += src[(y * f + j) * w + x * f + i];
      out[y * W + x] = s / (f * f);
    }
  if (r > 0) {
    const tmp = new Float32Array(W * H);
    const k = 2 * r + 1;
    for (let pass = 0; pass < 2; pass++) {
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          let s = 0;
          for (let d = -r; d <= r; d++) s += out[y * W + Math.min(W - 1, Math.max(0, x + d))];
          tmp[y * W + x] = s / k;
        }
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          let s = 0;
          for (let d = -r; d <= r; d++) s += tmp[Math.min(H - 1, Math.max(0, y + d)) * W + x];
          out[y * W + x] = s / k;
        }
    }
  }
  return { v: out, W, H };
}

const R = 6378137;

/** Drop points that barely bend the line (radial distance under half a cell), keeping the ring closed. */
function thin(ring: number[][]) {
  if (ring.length < 8) return ring;
  const out = [ring[0]];
  for (let i = 1; i < ring.length - 1; i++) {
    const p = out[out.length - 1];
    const q = ring[i];
    if (Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]) >= 1.5) out.push(q);
  }
  out.push(ring[ring.length - 1]);
  return out.length >= 4 ? out : ring;
}

function bands(v: Float32Array, W: number, H: number, thresholds: number[], region: Msg["region"], minArea: number) {
  const { X0, X1, Y0, Y1 } = region;
  const lon = (x: number) => ((X0 + (x / W) * (X1 - X0)) / R) * (180 / Math.PI);
  const lat = (y: number) => (2 * Math.atan(Math.exp((Y1 - (y / H) * (Y1 - Y0)) / R)) - Math.PI / 2) * (180 / Math.PI);
  const r5 = (n: number) => Math.round(n * 1e4) / 1e4;
  const gen = contours().size([W, H]).thresholds(thresholds);
  return gen(Array.from(v)).map((c, t) => {
    const polys: number[][][][] = [];
    for (const poly of c.coordinates) {
      // Drop specks: a ring's area in grid cells (shoelace).
      const outer = poly[0];
      let a = 0;
      for (let i = 0, j = outer.length - 1; i < outer.length; j = i++) a += (outer[j][0] - outer[i][0]) * (outer[j][1] + outer[i][1]);
      if (Math.abs(a) / 2 < minArea) continue;
      polys.push(
        poly
          .filter((ring, k) => {
            if (k === 0) return true;
            let b = 0;
            for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) b += (ring[j][0] - ring[i][0]) * (ring[j][1] + ring[i][1]);
            return Math.abs(b) / 2 >= minArea;
          })
          .map((ring) => thin(ring).map(([x, y]) => [r5(lon(x)), r5(lat(y))])),
      );
    }
    return { t, polys };
  });
}

self.onmessage = (e: MessageEvent<Msg>) => {
  const { id, w, h, region, cover, precip, cold } = e.data;
  const c = prep(cover, w, h, 3, 2);
  // One feature per polygon: a single band across the whole region would overflow a tile's vertex buffer.
  const clouds = bands(c.v, c.W, c.H, CLOUD_T, region, 6).flatMap(({ t, polys }) => polys.map((poly) => ({ type: "Feature" as const, properties: { t }, geometry: { type: "Polygon" as const, coordinates: poly } })));
  const rain = new Float32Array(precip.length);
  const snow = new Float32Array(precip.length);
  let anySnow = false;
  for (let i = 0; i < precip.length; i++) {
    if (cold[i]) {
      snow[i] = precip[i];
      anySnow ||= precip[i] > 0;
    } else rain[i] = precip[i];
  }
  const radar = [];
  for (const [field, isSnow] of [[rain, 0], ...(anySnow ? [[snow, 1]] : [])] as [Float32Array, number][]) {
    const p = prep(field, w, h, 2, 1);
    for (const { t, polys } of bands(p.v, p.W, p.H, RAIN_T, region, 3)) for (const poly of polys) radar.push({ type: "Feature" as const, properties: { t, snow: isSnow }, geometry: { type: "Polygon" as const, coordinates: poly } });
  }
  (self as unknown as Worker).postMessage({ id, clouds: { type: "FeatureCollection", features: clouds }, radar: { type: "FeatureCollection", features: radar } });
};
