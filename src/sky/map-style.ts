import type { ExpressionSpecification, LayerSpecification, StyleSpecification } from "maplibre-gl";
import { PALETTE } from "@/scene/Context";

/**
 * The Sites map's cartography: one map from the continent down to the campus, drawn in the twin's own map
 * palette (Context.tsx), so that at the bottom of the zoom the vector map under the campus is the same pale (or
 * night) plan the twin draws around itself, and the hand-over to Today is a cross-fade between two pictures of
 * the same thing.
 *
 *  - Territory: OpenStreetMap vector tiles from OpenFreeMap (keyless, OpenMapTiles schema), with relief shaded
 *    from the AWS/Mapzen terrain tiles (keyless, Terrarium encoding).
 *  - Weather: drawn as data, not as a simulation: the GOES cloud field and the MRMS radar as contoured bands
 *    (see weather-field.ts), crisp at every zoom and fading out as you come down under them.
 */

export const OFM = "https://tiles.openfreemap.org";
const DEM = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";

export const MAP_CREDITS = "© OpenStreetMap contributors · OpenFreeMap · Relief: AWS Terrain Tiles (Mapzen, USGS) · Clouds and radar: NOAA nowCOAST (GOES, NWS/OAR MRMS)";

export interface MapTheme {
  dark: boolean;
  bg: string;
  water: string;
  waterLine: string;
  green: string;
  wood: string;
  field: string;
  paved: string;
  road: string;
  roadCase: string;
  minor: string;
  rail: string;
  building: string;
  boundary: string;
  label: string;
  labelMinor: string;
  halo: string;
  shadow: string;
  highlight: string;
  accent: string;
  cloud: string;
  /** Precipitation bands, light to heavy. */
  rain: [string, string, string, string, string];
  snow: [string, string, string, string, string];
  site: string;
  ring: string;
}

export function mapTheme(dark: boolean): MapTheme {
  const p = dark ? PALETTE.dark : PALETTE.light;
  return dark
    ? {
        dark,
        bg: "#0b121b",
        water: "#0a1a29",
        waterLine: "#14304a",
        green: p.green,
        wood: "#0c1b19",
        field: p.field,
        paved: p.paved,
        road: "#1f2c3d",
        roadCase: "#0b121b",
        minor: "#162130",
        rail: p.rail,
        building: "#16212e",
        boundary: "#34465e",
        label: "#9aabbf",
        labelMinor: "#66788e",
        halo: "#0b121b",
        shadow: "#000000",
        highlight: "#33475f",
        accent: "#0d1620",
        cloud: "#dde7f4",
        rain: ["#1f6f7c", "#2fa395", "#73cf8c", "#d7ea7a", "#ffc061"],
        snow: ["#4b6a9c", "#6f8fc7", "#9db7e8", "#c9daf7", "#f1f6ff"],
        site: "#ffffff",
        ring: "#8fb3d9",
      }
    : {
        dark,
        bg: "#eef1f4",
        water: p.water,
        waterLine: "#b5cde2",
        green: p.green,
        wood: "#d2e0d0",
        field: p.field,
        paved: p.paved,
        road: p.road,
        roadCase: "#d9e0e7",
        minor: p.minor,
        rail: p.rail,
        building: "#e3e8ee",
        boundary: "#a6b3c2",
        label: "#4b5868",
        labelMinor: "#7d8a99",
        halo: "#eef1f4",
        shadow: "#7d8ea3",
        highlight: "#ffffff",
        accent: "#c3ccd6",
        cloud: "#51647c",
        rain: ["#3a9bab", "#2a9d7e", "#5fb85f", "#c9b52e", "#e5822f"],
        snow: ["#7f97c4", "#6683bd", "#4f6fb3", "#3d5ca6", "#2c4a96"],
        site: "#0f1a26",
        ring: "#3d6a9a",
      };
}

export const zoomFade = (stops: [number, number][], inner: number | ExpressionSpecification = 1): ExpressionSpecification =>
  ["interpolate", ["linear"], ["zoom"], ...stops.flatMap(([z, v]) => [z, typeof inner === "number" ? v * inner : ["*", v, inner]])] as ExpressionSpecification;

/** Opacity of a weather band: thicker cloud / heavier rain stacks more; the whole field lets go as you come down under it. */
const band = (lo: number, hi: number, k: number): ExpressionSpecification => zoomFade(
  [
    [4, 1],
    [10.5, 1],
    [13, 0.35],
    [14.5, 0],
  ],
  ["*", k, ["interpolate", ["linear"], ["get", "t"], 0, lo, 4, hi]] as ExpressionSpecification,
);

export interface Amounts {
  clouds: number;
  radar: number;
  relief: number;
}

/** Paint values that depend on the weather control. */
export function weatherPaint(t: MapTheme, a: Amounts) {
  const dk = t.dark;
  return {
    cloudFill: band(dk ? 0.05 : 0.035, dk ? 0.13 : 0.08, a.clouds),
    cloudLine: band(dk ? 0.28 : 0.22, dk ? 0.45 : 0.35, a.clouds),
    radarFill: band(dk ? 0.28 : 0.26, dk ? 0.42 : 0.4, a.radar),
    radarLine: band(0.7, 0.95, a.radar),
    relief: (dk ? 0.5 : 0.24) * a.relief,
  };
}

const ramp = (cols: string[]): ExpressionSpecification => ["match", ["get", "t"], 0, cols[0], 1, cols[1], 2, cols[2], 3, cols[3], cols[4]] as ExpressionSpecification;

const name: ExpressionSpecification = ["coalesce", ["get", "name_en"], ["get", "name:latin"], ["get", "name"]];

export function mapStyle(t: MapTheme, a: Amounts): StyleSpecification {
  const w = weatherPaint(t, a);
  const roads = (cls: string[], col: string, widths: number[], minzoom = 5): LayerSpecification => ({
    id: `road-${cls[0]}`,
    type: "line",
    source: "ofm",
    "source-layer": "transportation",
    minzoom,
    filter: ["in", ["get", "class"], ["literal", cls]],
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": col,
      "line-width": ["interpolate", ["exponential", 1.6], ["zoom"], 5, widths[0], 10, widths[1], 14, widths[2], 18, widths[3]],
    },
  });
  const layers: LayerSpecification[] = [
    { id: "bg", type: "background", paint: { "background-color": t.bg } },
    {
      id: "landcover",
      type: "fill",
      source: "ofm",
      "source-layer": "landcover",
      filter: ["in", ["get", "class"], ["literal", ["wood", "forest", "grass", "farmland", "wetland"]]],
      paint: {
        "fill-color": ["match", ["get", "class"], "farmland", t.field, "wood", t.wood, "forest", t.wood, t.green],
        "fill-opacity": ["interpolate", ["linear"], ["zoom"], 4, 0.55, 12, 0.85],
      },
    },
    {
      id: "landuse",
      type: "fill",
      source: "ofm",
      "source-layer": "landuse",
      minzoom: 8,
      filter: ["in", ["get", "class"], ["literal", ["residential", "industrial", "commercial", "retail", "railway"]]],
      paint: { "fill-color": t.paved, "fill-opacity": ["interpolate", ["linear"], ["zoom"], 8, 0.4, 13, 0.9] },
    },
    { id: "park", type: "fill", source: "ofm", "source-layer": "park", paint: { "fill-color": t.green, "fill-opacity": 0.7 } },
    {
      id: "relief",
      type: "hillshade",
      source: "dem",
      maxzoom: 16,
      paint: {
        "hillshade-shadow-color": t.shadow,
        "hillshade-highlight-color": t.highlight,
        "hillshade-accent-color": t.accent,
        "hillshade-exaggeration": w.relief,
        "hillshade-illumination-direction": 315,
      },
    },
    { id: "water", type: "fill", source: "ofm", "source-layer": "water", paint: { "fill-color": t.water } },
    {
      id: "water-edge",
      type: "line",
      source: "ofm",
      "source-layer": "water",
      minzoom: 6,
      paint: { "line-color": t.waterLine, "line-width": ["interpolate", ["linear"], ["zoom"], 6, 0.4, 14, 1] },
    },
    {
      id: "waterway",
      type: "line",
      source: "ofm",
      "source-layer": "waterway",
      minzoom: 7,
      filter: ["in", ["get", "class"], ["literal", ["river", "canal"]]],
      paint: { "line-color": t.water, "line-width": ["interpolate", ["exponential", 1.5], ["zoom"], 7, 0.6, 14, 4, 18, 14] },
    },
    {
      id: "boundary-state",
      type: "line",
      source: "ofm",
      "source-layer": "boundary",
      filter: ["all", ["<=", ["coalesce", ["get", "admin_level"], 99], 4], ["!=", ["coalesce", ["get", "maritime"], 0], 1]],
      paint: { "line-color": t.boundary, "line-width": ["interpolate", ["linear"], ["zoom"], 3, 0.6, 10, 1.2], "line-dasharray": [3, 2], "line-opacity": 0.8 },
    },
    roads(["minor", "service", "track"], t.minor, [0, 0.2, 1.6, 9], 11),
    {
      id: "road-major-case",
      type: "line",
      source: "ofm",
      "source-layer": "transportation",
      minzoom: 5,
      filter: ["in", ["get", "class"], ["literal", ["motorway", "trunk", "primary"]]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": t.roadCase, "line-width": ["interpolate", ["exponential", 1.6], ["zoom"], 5, 0.8, 10, 2.6, 14, 6, 18, 24] },
    },
    roads(["secondary", "tertiary"], t.road, [0, 0.6, 2.4, 12], 8),
    roads(["motorway", "trunk", "primary"], t.road, [0.4, 1.4, 4, 18]),
    {
      id: "rail",
      type: "line",
      source: "ofm",
      "source-layer": "transportation",
      minzoom: 9,
      filter: ["==", ["get", "class"], "rail"],
      paint: { "line-color": t.rail, "line-width": ["interpolate", ["linear"], ["zoom"], 9, 0.5, 16, 1.6] },
    },
    {
      id: "building",
      type: "fill",
      source: "ofm",
      "source-layer": "building",
      minzoom: 13,
      paint: { "fill-color": t.building, "fill-outline-color": t.roadCase, "fill-opacity": ["interpolate", ["linear"], ["zoom"], 13, 0, 14.5, 1] },
    },

    // Weather: the cloud field, then the radar, as stacked contour bands.
    { id: "cloud-fill", type: "fill", source: "clouds", paint: { "fill-color": t.cloud, "fill-opacity": w.cloudFill, "fill-antialias": true } },
    { id: "cloud-line", type: "line", source: "clouds", paint: { "line-color": t.cloud, "line-width": ["interpolate", ["linear"], ["zoom"], 4, 0.4, 10, 0.9], "line-opacity": w.cloudLine } },
    { id: "radar-fill", type: "fill", source: "radar", paint: { "fill-color": ["case", ["==", ["get", "snow"], 1], ramp(t.snow), ramp(t.rain)], "fill-opacity": w.radarFill } },
    {
      id: "radar-line",
      type: "line",
      source: "radar",
      paint: { "line-color": ["case", ["==", ["get", "snow"], 1], ramp(t.snow), ramp(t.rain)], "line-width": ["interpolate", ["linear"], ["zoom"], 4, 0.4, 10, 1], "line-opacity": w.radarLine },
    },

    // Sites: range rings round the one in focus, a mark and a name on each.
    {
      id: "ring",
      type: "line",
      source: "rings",
      paint: { "line-color": t.ring, "line-width": 1, "line-opacity": zoomFade([[5, 0.55], [11, 0.55], [12.5, 0]]), "line-dasharray": [2, 3] },
    },
    {
      id: "ring-label",
      type: "symbol",
      source: "ring-labels",
      layout: { "text-field": ["get", "label"], "text-font": ["Noto Sans Regular"], "text-size": 10.5, "text-letter-spacing": 0.08, "text-allow-overlap": true },
      paint: { "text-color": t.ring, "text-halo-color": t.halo, "text-halo-width": 1.1, "text-halo-blur": 0.5, "text-opacity": zoomFade([[5, 0.9], [11, 0.9], [12.5, 0]]) },
    },
    {
      id: "place-city",
      type: "symbol",
      source: "ofm",
      "source-layer": "place",
      minzoom: 4,
      filter: ["in", ["get", "class"], ["literal", ["city", "town"]]],
      layout: {
        "text-field": ["upcase", name],
        "text-font": ["Noto Sans Regular"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 4, ["match", ["get", "class"], "city", 10.5, 9], 10, ["match", ["get", "class"], "city", 14, 11.5]],
        "text-letter-spacing": 0.14,
        "text-max-width": 8,
        "symbol-sort-key": ["coalesce", ["get", "rank"], 99],
      },
      paint: { "text-color": ["match", ["get", "class"], "city", t.label, t.labelMinor], "text-halo-color": t.halo, "text-halo-width": 1.1, "text-halo-blur": 0.6, "text-opacity": zoomFade([[4, 1], [13, 1], [14.5, 0]]) },
    },
    {
      id: "place-state",
      type: "symbol",
      source: "ofm",
      "source-layer": "place",
      maxzoom: 7,
      filter: ["==", ["get", "class"], "state"],
      layout: { "text-field": ["upcase", name], "text-font": ["Noto Sans Regular"], "text-size": 11, "text-letter-spacing": 0.35 },
      paint: { "text-color": t.labelMinor, "text-halo-color": t.halo, "text-halo-width": 1, "text-halo-blur": 0.6, "text-opacity": 0.8 },
    },
    {
      id: "site-glow",
      type: "circle",
      source: "sites",
      paint: {
        "circle-color": t.ring,
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 3, 6, 10, 14, 13, 22],
        "circle-opacity": zoomFade([[3, 0.22], [12, 0.22], [13.5, 0]]),
        "circle-blur": 0.6,
      },
    },
    {
      id: "site-dot",
      type: "circle",
      source: "sites",
      paint: {
        "circle-color": t.site,
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 3, 2.6, 10, 4],
        "circle-stroke-color": t.ring,
        "circle-stroke-width": 1.5,
        "circle-opacity": zoomFade([[3, 1], [12, 1], [13.5, 0]]),
        "circle-stroke-opacity": zoomFade([[3, 1], [12, 1], [13.5, 0]]),
      },
    },
    {
      id: "site-name",
      type: "symbol",
      source: "sites",
      layout: {
        "text-field": ["upcase", ["get", "name"]],
        "text-font": ["Noto Sans Bold"],
        "text-size": 11,
        "text-letter-spacing": 0.16,
        "text-offset": [0, 1.3],
        "text-anchor": "top",
        "text-allow-overlap": true,
      },
      paint: { "text-color": t.site, "text-halo-color": t.halo, "text-halo-width": 1.8, "text-opacity": zoomFade([[3, 1], [11.5, 1], [12.5, 0]]) },
    },
  ];
  const empty = { type: "geojson" as const, data: { type: "FeatureCollection" as const, features: [] } };
  return {
    version: 8,
    glyphs: `${OFM}/fonts/{fontstack}/{range}.pbf`,
    sources: {
      ofm: { type: "vector", url: `${OFM}/planet` },
      dem: { type: "raster-dem", tiles: [DEM], tileSize: 256, encoding: "terrarium", maxzoom: 14 },
      clouds: { ...empty, tolerance: 0.6 },
      radar: { ...empty, tolerance: 0.4 },
      rings: empty,
      "ring-labels": empty,
      sites: empty,
    },
    layers,
  };
}

