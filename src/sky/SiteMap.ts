import maplibregl, { type CameraOptions, type LngLatLike, type Map as MlMap } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { Feature, FeatureCollection, LineString, Point } from "geojson";
import { SITES, SITE_BY_ID, type SiteId } from "@/sim/sites";
import type { Landing, TwinSnapshot } from "./bridge";
import { type Amounts, mapStyle, mapTheme, weatherPaint, zoomFade } from "./map-style";
import type { WeatherField } from "./weather-field";

/**
 * The Sites view's stage: one real map, from the continent down to the campus. It owns no 3D weather; the
 * weather is drawn on it as data (weather-field.ts), and Kent's campus is the twin photographing itself
 * straight down (bridge.ts), laid on the map where the twin stands, so the last zoom levels of a descent are
 * already the picture Today opens on.
 */

/** Overview: the site's city and country round it, tilted a little, so the relief reads as land. */
const OVERVIEW = { zoom: 8.35, pitch: 42, bearing: 0 };
export const OVERVIEW_ZOOM = OVERVIEW.zoom;

const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** A CSS-style cubic-bezier easing (x1, y1, x2, y2), solved for y at x = t. */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number) {
  const bx = (u: number) => 3 * (1 - u) * (1 - u) * u * x1 + 3 * (1 - u) * u * u * x2 + u * u * u;
  const by = (u: number) => 3 * (1 - u) * (1 - u) * u * y1 + 3 * (1 - u) * u * u * y2 + u * u * u;
  return (t: number) => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (bx(mid) < t) lo = mid;
      else hi = mid;
    }
    return by((lo + hi) / 2);
  };
}
/** The twin's world is metres from Kent's campus centre, x east, z south (scripts/osm-context.mjs). */
const KENT = SITE_BY_ID.KENT;
const KX = 111320 * Math.cos((KENT.lat * Math.PI) / 180);
const KZ = 110540;
export const twinToLngLat = (x: number, z: number): [number, number] => [KENT.lon + x / KX, KENT.lat - z / KZ];
const EARTH = 40075016.686;

const RINGS_KM = [10, 25, 50];

/** One level of a twin picture's pyramid on the map. */
interface TwinLevel {
  id: string;
  /** 0: the campus close up, 1: its map context. */
  family: number;
  n: number;
  mPerTex: number;
  canvas: HTMLCanvasElement;
  coords: [number, number][];
}

/** Fade a square picture out towards its edge: solid to 30 % of its width from the centre, gone by 50 %. */
function feather(c: HTMLCanvasElement) {
  const n = c.width;
  const g = c.getContext("2d")!;
  const r = g.createRadialGradient(n / 2, n / 2, n * 0.3, n / 2, n / 2, n * 0.5);
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    r.addColorStop(t, `rgba(0,0,0,${(1 - t * t * (3 - 2 * t)).toFixed(3)})`);
  }
  g.globalCompositeOperation = "destination-in";
  g.fillStyle = r;
  g.fillRect(0, 0, n, n);
  g.globalCompositeOperation = "source-over";
}

/** The twin's premultiplied pixels as a canvas with straight alpha. */
function straightAlpha(p: Uint8Array, n: number) {
  const c = document.createElement("canvas");
  c.width = c.height = n;
  const g = c.getContext("2d")!;
  const img = g.createImageData(n, n);
  const d = img.data;
  for (let i = 0; i < p.length; i += 4) {
    const a = p[i + 3];
    if (a === 255 || a === 0) {
      d[i] = p[i];
      d[i + 1] = p[i + 1];
      d[i + 2] = p[i + 2];
    } else {
      const k = 255 / a;
      d[i] = Math.min(255, p[i] * k);
      d[i + 1] = Math.min(255, p[i + 1] * k);
      d[i + 2] = Math.min(255, p[i + 2] * k);
    }
    d[i + 3] = a;
  }
  g.putImageData(img, 0, 0);
  return c;
}

export class SiteMap {
  readonly map: MlMap;
  private dark: boolean;
  private amounts: Amounts;
  private weather?: WeatherField;
  private focus: SiteId = "KENT";
  private twin?: { levels: TwinLevel[] };
  private loaded = false;
  private readyCbs: (() => void)[] = [];

  constructor(container: HTMLElement, dark: boolean, amounts: Amounts) {
    this.dark = dark;
    this.amounts = amounts;
    this.map = new maplibregl.Map({
      container,
      style: mapStyle(mapTheme(dark), amounts),
      ...this.overview("KENT"),
      interactive: false,
      attributionControl: false,
      maxPitch: 60,
      fadeDuration: 200,
      canvasContextAttributes: { antialias: true },
    });
    this.map.on("style.load", () => {
      this.styled = true;
      this.populate();
      if (!this.loaded) {
        this.loaded = true;
        this.readyCbs.splice(0).forEach((f) => f());
      }
    });
    // A missing tile or glyph is not an error worth a console full of them.
    this.map.on("error", (e) => console.debug("Map:", e.error?.message ?? e));
  }

  /**
   * The style (layers and sources) is in place and can take layers and paint changes. Not
   * map.isStyleLoaded(), which also waits for every tile in view and so stays false for most of a session
   * on a real network: gating on it kept the campus picture (and weather paint) off the map.
   */
  private styled = false;

  ready(f: () => void) {
    if (this.loaded) f();
    else this.readyCbs.push(f);
  }

  /** Everything the style doesn't carry: the data, the twin's picture. Runs again after a theme swap. */
  private populate() {
    this.setSites(this.focus);
    if (this.weather) this.setWeather(this.weather);
    if (this.twin) this.addTwin();
  }

  setTheme(dark: boolean) {
    if (dark === this.dark) return;
    this.dark = dark;
    this.styled = false;
    this.map.setStyle(mapStyle(mapTheme(dark), this.amounts), { diff: false });
  }

  setAmounts(a: Amounts) {
    this.amounts = a;
    if (!this.styled) return;
    const w = weatherPaint(mapTheme(this.dark), a);
    const m = this.map;
    m.setPaintProperty("cloud-fill", "fill-opacity", w.cloudFill);
    m.setPaintProperty("cloud-line", "line-opacity", w.cloudLine);
    m.setPaintProperty("radar-fill", "fill-opacity", w.radarFill);
    m.setPaintProperty("radar-line", "line-opacity", w.radarLine);
    m.setPaintProperty("relief", "hillshade-exaggeration", w.relief);
  }

  setWeather(f: WeatherField) {
    this.weather = f;
    const src = (id: string) => this.map.getSource(id) as maplibregl.GeoJSONSource | undefined;
    src("clouds")?.setData(f.clouds);
    src("radar")?.setData(f.radar);
  }

  /** The sites' marks, and range rings round the one in focus. */
  setSites(focus: SiteId) {
    this.focus = focus;
    const s = SITE_BY_ID[focus];
    const pts: FeatureCollection<Point> = {
      type: "FeatureCollection",
      features: SITES.map((x) => ({ type: "Feature", properties: { name: x.short, id: x.id }, geometry: { type: "Point", coordinates: [x.lon, x.lat] } })),
    };
    const kx = 111.32 * Math.cos((s.lat * Math.PI) / 180);
    const rings: Feature<LineString>[] = RINGS_KM.map((km) => ({
      type: "Feature",
      properties: { km },
      geometry: {
        type: "LineString",
        coordinates: Array.from({ length: 181 }, (_, i) => {
          const a = (i / 180) * Math.PI * 2;
          return [s.lon + (Math.sin(a) * km) / kx, s.lat + (Math.cos(a) * km) / 110.57];
        }),
      },
    }));
    (this.map.getSource("sites") as maplibregl.GeoJSONSource | undefined)?.setData(pts);
    (this.map.getSource("rings") as maplibregl.GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: rings });
  }

  /**
   * The twin's own top-down pictures (near: the campus, wide: its map context), laid where they stand. Rows
   * arrive north first with east on the left (the plan view looks south), so the corners are given mirrored.
   *
   * Each picture goes on the map as a small pyramid of itself (halved and halved again), every level drawn
   * from the overview down, so the campus is on the GPU and on screen before the camera ever turns to it: it
   * is a speck at the overview and simply grows as the camera comes down. Each level takes over from the
   * coarser one where it would no longer be minified more than about 2x (no shimmer as it grows), and the
   * coarser one lets go once it is covered. A fresh picture (theme, a later visit) is drawn into the same
   * canvases, so nothing is removed and re-added under the camera.
   */
  setTwin(snap: TwinSnapshot) {
    const tiers = snap.tiers.slice(0, 2);
    const fresh = !this.twin || this.twin.levels.length === 0;
    const levels: TwinLevel[] = fresh ? [] : this.twin!.levels;
    let k = 0;
    tiers.forEach((t, ti) => {
      const full = straightAlpha(t.px, t.n);
      // The wide picture's own map context is sparser than the street map round it (and darker at night), so
      // its edge is feathered into a soft disc: the campus and its blocks are solid, the rest melts into the
      // map instead of showing as a square patch. The landing view sits well inside the solid core.
      if (ti === 1) feather(full);
      const h = t.extent / 2;
      const coords = [twinToLngLat(t.cx + h, t.cz - h), twinToLngLat(t.cx - h, t.cz - h), twinToLngLat(t.cx - h, t.cz + h), twinToLngLat(t.cx + h, t.cz + h)];
      // Sizes: the near picture from full down to 768 px (below that the wide one already has the detail);
      // the wide one from full down to 128 px, the speck at the overview.
      const floor = ti === 0 ? 768 : 128;
      let src: HTMLCanvasElement = full;
      for (let n = t.n; n >= floor; n = n / 2) {
        let c: HTMLCanvasElement;
        if (n === t.n) c = full;
        else {
          c = document.createElement("canvas");
          c.width = c.height = n;
          const g = c.getContext("2d")!;
          g.imageSmoothingEnabled = true;
          g.imageSmoothingQuality = "high";
          g.drawImage(src, 0, 0, n, n);
        }
        src = c;
        if (fresh) levels.push({ id: `twin-${ti}-${n}`, family: ti, n, mPerTex: t.extent / n, canvas: c, coords });
        else {
          // Same layout as before: paint into the canvas the map already holds.
          const L = levels[k];
          if (L && L.n === n) {
            const g = L.canvas.getContext("2d")!;
            g.clearRect(0, 0, n, n);
            g.drawImage(c, 0, 0);
          }
        }
        k++;
      }
    });
    this.twin = { levels };
    if (!this.styled) return;
    if (fresh) this.addTwin();
    else {
      // Re-upload each canvas once.
      for (const L of levels) {
        const s = this.map.getSource(L.id) as maplibregl.CanvasSource | undefined;
        s?.play();
        requestAnimationFrame(() => requestAnimationFrame(() => s?.pause()));
      }
      this.map.triggerRepaint();
    }
  }

  /** The zoom at which Today's plan view will be met, so the sharpest level is fully in by then. */
  private landZoom = 18.5;

  private addTwin() {
    const m = this.map;
    const levels = this.twin?.levels ?? [];
    // Coarse first, the campus above its surroundings; all of it under the weather, which lets go of the
    // ground as the camera comes down through it.
    const below = m.getLayer("cloud-fill") ? "cloud-fill" : "ring";
    const sorted = [...levels].sort((a, b) => (a.family !== b.family ? b.family - a.family : b.mPerTex - a.mPerTex));
    for (const L of sorted) {
      if (m.getLayer(L.id)) m.removeLayer(L.id);
      if (m.getSource(L.id)) m.removeSource(L.id);
      m.addSource(L.id, { type: "canvas", canvas: L.canvas, coordinates: L.coords as [[number, number], [number, number], [number, number], [number, number]], animate: false });
      m.addLayer({ id: L.id, type: "raster", source: L.id, paint: { "raster-opacity": 1, "raster-fade-duration": 0, "raster-resampling": "linear" } }, below);
    }
    this.fadeTwin();
  }

  /**
   * Where each level of the pyramid comes in and lets go. A level is sharp enough once a texel is no more than
   * about two screen pixels' worth of ground; it cross-fades in over half a zoom level just before that, and
   * the coarser level of the same picture is dropped once it is covered. The sharpest level of all is fully in
   * a touch before the landing zoom, so the last frame of the descent is the twin's own picture, pixel for pixel.
   */
  private fadeTwin() {
    const m = this.map;
    const levels = this.twin?.levels ?? [];
    const lat = KENT.lat;
    const zSharp = (mPerTex: number) => Math.log2((EARTH * Math.cos((lat * Math.PI) / 180)) / (512 * 2 * mPerTex));
    for (const fam of [0, 1]) {
      const own = levels.filter((L) => L.family === fam).sort((a, b) => b.mPerTex - a.mPerTex); // coarse → fine
      own.forEach((L, i) => {
        if (!m.getLayer(L.id)) return;
        const coarsest = fam === 1 && i === 0;
        let end = zSharp(L.mPerTex);
        if (i === own.length - 1 && fam === 0) end = Math.min(end, this.landZoom - 0.05);
        const start = end - 0.5;
        const next = own[i + 1];
        const nextEnd = next ? Math.min(zSharp(next.mPerTex), fam === 0 && i + 1 === own.length - 1 ? this.landZoom - 0.05 : 99) : undefined;
        // The coarsest picture is there from the start; the near picture's first level comes in over the wide one.
        const opacity: maplibregl.ExpressionSpecification | number = coarsest ? 1 : zoomFade([[start, 0], [end, 1]]);
        m.setPaintProperty(L.id, "raster-opacity", opacity);
        // Dropped once the next level of the same picture covers it (saves the fill).
        m.setLayerZoomRange(L.id, coarsest ? 0 : Math.max(0, start - 0.01), nextEnd !== undefined ? nextEnd + 0.01 : 24);
      });
    }
  }

  /** Today's plan view's zoom on this screen: the sharpest picture is fully in a touch before it. */
  setLandingZoom(z: number) {
    if (Math.abs(z - this.landZoom) < 0.01) return;
    this.landZoom = z;
    if (this.styled) this.fadeTwin();
  }

  /**
   * Fetch, ahead of time and at low priority, the map tiles the descent onto Kent will need: the streets and
   * buildings round the campus at every zoom the camera passes through, and the relief under them. They land
   * in the browser's cache, so when the camera gets there the map draws them at once instead of asking the
   * network mid-dive. Once per session; cheap (a few hundred kB).
   */
  private prefetched = false;
  prefetchDescent(l: Landing) {
    if (this.prefetched || !this.styled) return;
    const vec = (this.map.getSource("ofm") as maplibregl.VectorTileSource | undefined)?.tiles?.[0];
    const dem = (this.map.getSource("dem") as maplibregl.RasterDEMTileSource | undefined)?.tiles?.[0];
    if (!vec) return;
    this.prefetched = true;
    const [lon, lat] = twinToLngLat(l.cx, l.cz);
    const c = this.map.getContainer();
    const w = c.clientWidth || 1440;
    const h = c.clientHeight || 900;
    const urls: string[] = [];
    const add = (tpl: string, z: number, size: number, maxz: number, minz = 0) => {
      const tz = Math.min(maxz, Math.max(minz, Math.floor(z + Math.log2(512 / size))));
      const n = 2 ** tz;
      const x = ((lon + 180) / 360) * n;
      const yr = Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
      const y = ((1 - yr / Math.PI) / 2) * n;
      // Half the screen in tiles, at the bottom of this zoom's range where a tile is smallest on screen.
      const tilePx = 512 * 2 ** (z - tz);
      const hx = Math.ceil(w / 2 / tilePx);
      const hy = Math.ceil(h / 2 / tilePx);
      for (let i = Math.floor(x) - hx; i <= Math.floor(x) + hx; i++)
        for (let j = Math.floor(y) - hy; j <= Math.floor(y) + hy; j++) urls.push(tpl.replace("{z}", String(tz)).replace("{x}", String(i)).replace("{y}", String(j)));
    };
    for (let z = 9; z <= 15; z++) {
      add(vec, z, 512, 14);
      if (dem) add(dem, z, 256, 14);
    }
    const queue = [...new Set(urls)];
    const next = (): Promise<void> | undefined => {
      const u = queue.shift();
      if (!u) return;
      return fetch(u, { priority: "low" } as RequestInit)
        .then((r) => r.arrayBuffer())
        .catch(() => undefined)
        .then(() => next());
    };
    for (let i = 0; i < 4; i++) void next();
  }

  overview(id: SiteId): CameraOptions & { center: LngLatLike } {
    const s = SITE_BY_ID[id];
    return { center: [s.lon, s.lat], ...OVERVIEW };
  }

  /** Today's plan view as a map camera: the same ground point under the centre, the same metres per pixel, south up. */
  landingCam(l: Landing): CameraOptions & { center: LngLatLike } {
    const [lon, lat] = twinToLngLat(l.cx, l.cz);
    const zoom = Math.log2((EARTH * Math.cos((lat * Math.PI) / 180)) / (512 * l.mPerPx));
    return { center: [lon, lat], zoom, pitch: 0, bearing: 180 };
  }

  /** A remote site, landed: close over its ground, tilted. */
  remoteCam(id: SiteId): CameraOptions & { center: LngLatLike } {
    const s = SITE_BY_ID[id];
    return { center: [s.lon, s.lat], zoom: 14.6, pitch: 52, bearing: 24 };
  }

  jump(cam: CameraOptions) {
    this.map.stop();
    this.map.jumpTo(cam);
  }

  /** Fly (zooming out and back in on a long move), calling `done` when it arrives. */
  fly(cam: CameraOptions & { center: LngLatLike }, ms: number, done?: () => void, curve = 1.42, easing: (t: number) => number = easeInOutCubic) {
    const m = this.map;
    m.stop();
    if (done) m.once("moveend", done);
    m.flyTo({ ...cam, duration: ms, curve, essential: true, easing });
  }

  resize() {
    this.map.resize();
  }

  dispose() {
    this.map.remove();
  }
}
