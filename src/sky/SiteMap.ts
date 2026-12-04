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
/** The twin's world is metres from Kent's campus centre, x east, z south (scripts/osm-context.mjs). */
const KENT = SITE_BY_ID.KENT;
const KX = 111320 * Math.cos((KENT.lat * Math.PI) / 180);
const KZ = 110540;
export const twinToLngLat = (x: number, z: number): [number, number] => [KENT.lon + x / KX, KENT.lat - z / KZ];
const EARTH = 40075016.686;

const RINGS_KM = [10, 25, 50];

export class SiteMap {
  readonly map: MlMap;
  private dark: boolean;
  private amounts: Amounts;
  private weather?: WeatherField;
  private focus: SiteId = "KENT";
  private twin?: { canvases: HTMLCanvasElement[]; coords: [number, number][][] };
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
      this.populate();
      if (!this.loaded) {
        this.loaded = true;
        this.readyCbs.splice(0).forEach((f) => f());
      }
    });
    // A missing tile or glyph is not an error worth a console full of them.
    this.map.on("error", (e) => console.debug("Map:", e.error?.message ?? e));
  }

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
    this.map.setStyle(mapStyle(mapTheme(dark), this.amounts), { diff: false });
  }

  setAmounts(a: Amounts) {
    this.amounts = a;
    if (!this.map.isStyleLoaded()) return;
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
    const labels: Feature<Point>[] = RINGS_KM.map((km) => ({ type: "Feature", properties: { label: `${km} KM` }, geometry: { type: "Point", coordinates: [s.lon, s.lat - km / 110.57] } }));
    (this.map.getSource("sites") as maplibregl.GeoJSONSource | undefined)?.setData(pts);
    (this.map.getSource("rings") as maplibregl.GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: rings });
    (this.map.getSource("ring-labels") as maplibregl.GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: labels });
  }

  /**
   * The twin's own top-down pictures (near: the campus, wide: its map context), laid where they stand. Rows
   * arrive north first with east on the left (the plan view looks south), so the corners are given mirrored.
   */
  setTwin(snap: TwinSnapshot) {
    const canvases: HTMLCanvasElement[] = [];
    const coords: [number, number][][] = [];
    for (const t of snap.tiers.slice(0, 2)) {
      const c = document.createElement("canvas");
      c.width = c.height = t.n;
      const g = c.getContext("2d")!;
      const img = g.createImageData(t.n, t.n);
      const d = img.data;
      const p = t.px;
      // Premultiplied to straight alpha.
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
      const h = t.extent / 2;
      canvases.push(c);
      coords.push([twinToLngLat(t.cx + h, t.cz - h), twinToLngLat(t.cx - h, t.cz - h), twinToLngLat(t.cx - h, t.cz + h), twinToLngLat(t.cx + h, t.cz + h)]);
    }
    this.twin = { canvases, coords };
    if (this.map.isStyleLoaded()) this.addTwin();
  }

  private addTwin() {
    const m = this.map;
    const t = this.twin!;
    // Near (the campus, sharp) above wide (its surroundings); both under the rings and names.
    const ids = ["twin-wide", "twin-near"];
    const fades: [number, number][][] = [
      [
        [13.2, 0],
        [14.6, 1],
      ],
      [
        [14.3, 0],
        [15.3, 1],
      ],
    ];
    ids.forEach((id, k) => {
      const i = k === 0 ? 1 : 0; // tiers: 0 near, 1 wide
      if (m.getLayer(id)) m.removeLayer(id);
      if (m.getSource(id)) m.removeSource(id);
      if (!t.canvases[i]) return;
      m.addSource(id, { type: "canvas", canvas: t.canvases[i], coordinates: t.coords[i] as [[number, number], [number, number], [number, number], [number, number]], animate: false });
      m.addLayer({ id, type: "raster", source: id, paint: { "raster-opacity": zoomFade(fades[k]), "raster-fade-duration": 0, "raster-resampling": "linear" } }, "ring");
    });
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
  fly(cam: CameraOptions & { center: LngLatLike }, ms: number, done?: () => void, curve = 1.42) {
    const m = this.map;
    m.stop();
    if (done) m.once("moveend", done);
    m.flyTo({ ...cam, duration: ms, curve, essential: true, easing: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2) });
  }

  resize() {
    this.map.resize();
  }

  dispose() {
    this.map.remove();
  }
}
