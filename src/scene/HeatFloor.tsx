import { useEffect, useMemo } from "react";
import { BufferAttribute, BufferGeometry, Color, DataTexture, DataUtils, HalfFloatType, NearestFilter, RedFormat, Vector2 } from "three";
import { bandT, CLIMATE_REGIONS, climateAt, HEAT_STOPS, heatRange, sensorReadings } from "@/sim/climate-field";
import { twin, useTwin, type HeatLayer } from "@/sim/store";
import { overlayMaterial } from "./strokes";

/**
 * The climate field on the floor. Each space's field is sampled on a coarse
 * grid as a position on the heat ramp (not a colour) into one shared texture;
 * the shader smooths between samples, colours it with the same ramp the legend
 * and plants use, and draws fine contour lines where the value steps. One draw
 * for all spaces.
 */
const NX = 24;
const NZ = 32;
const Y = 0.105;
/** Marks a space with no reading of this metric. */
const NONE = -8;

export function HeatFloor({ layer }: { layer: Exclude<HeatLayer, null> }) {
  const { geo, tex, mat, data } = useMemo(() => {
    const n = CLIMATE_REGIONS.length;
    const data = new Uint16Array(NX * n * NZ);
    const tex = new DataTexture(data, NX * n, NZ, RedFormat, HalfFloatType);
    tex.magFilter = tex.minFilter = NearestFilter;
    const mat = overlayMaterial(
      {},
      {
        key: "heat",
        uniforms: { uField: { value: tex }, uCells: { value: new Vector2(NX, NZ) }, uStops: { value: HEAT_STOPS.map((h) => rgb(h)) } },
        vert: "attribute vec4 aPlate;\nattribute vec2 aTile;\nvarying vec4 vPlate;\nvarying vec2 vTile;\n",
        begin: "vPlate = aPlate;\nvTile = aTile;",
        fragHead: HEAT_HEAD,
        frag: HEAT_FRAG,
      },
    );
    return { geo: plates(), tex, mat, data };
  }, []);
  useEffect(() => () => (geo.dispose(), tex.dispose(), mat.dispose()), [geo, tex, mat]);

  useEffect(() => {
    const draw = () => {
      const s = twin().sim;
      CLIMATE_REGIONS.forEach((r, k) => {
        const [x0, z0, x1, z1] = r.bounds;
        const has = !!sensorReadings(s, r.id, layer === "vpd" ? "temp" : layer);
        const band = heatRange(s, r.id, layer);
        const y = r.sensors.reduce((a, sn) => a + sn.y, 0) / Math.max(1, r.sensors.length);
        for (let j = 0; j < NZ; j++)
          for (let i = 0; i < NX; i++) {
            const v = has ? climateAt(s, r.id, layer, x0 + ((i + 0.5) / NX) * (x1 - x0), y, z0 + ((j + 0.5) / NZ) * (z1 - z0)) : null;
            data[j * NX * CLIMATE_REGIONS.length + k * NX + i] = DataUtils.toHalfFloat(has ? bandT(v ?? band[1], band) : NONE);
          }
      });
      tex.needsUpdate = true;
    };
    draw();
    return useTwin.subscribe((st, prev) => {
      if (st.sim !== prev.sim) draw();
    });
  }, [data, layer, tex]);

  return <mesh geometry={geo} material={mat} renderOrder={1} raycast={() => null} />;
}

/** The ramp blends in screen colour, as rampRGB does, so keep the stops as written. */
const rgb = (hex: string) => new Color().setStyle(hex).convertLinearToSRGB();

/** One quad per space. `aPlate`: metres from its centre and its half size. `aTile`: its tile in the texture, and strength. */
function plates() {
  const pos: number[] = [];
  const plate: number[] = [];
  const tile: number[] = [];
  const index: number[] = [];
  CLIMATE_REGIONS.forEach((r, k) => {
    const [x0, z0, x1, z1] = r.bounds;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const w = (x1 - x0) / 2 - 0.15;
    const d = (z1 - z0) / 2 - 0.15;
    const at = pos.length / 3;
    for (const v of [-1, 1])
      for (const u of [-1, 1]) {
        pos.push(cx + u * w, Y, cz + v * d);
        plate.push(u * w, v * d, w, d);
        // Under a crop the plants carry the colour, so the floor only fills the aisles in, fainter.
        tile.push(k, r.id.startsWith("G") ? 0.5 : 0.8);
      }
    index.push(at, at + 2, at + 1, at + 1, at + 2, at + 3);
  });
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("aPlate", new BufferAttribute(new Float32Array(plate), 4));
  g.setAttribute("aTile", new BufferAttribute(new Float32Array(tile), 2));
  g.setIndex(index);
  return g;
}

const HEAT_HEAD = `
varying vec4 vPlate;
varying vec2 vTile;
uniform highp sampler2D uField;
uniform vec2 uCells;
uniform vec3 uStops[7];
float heatCell(ivec2 c) {
  c = clamp(c, ivec2(0), ivec2(uCells) - 1);
  return texelFetch(uField, ivec2(c.x + int(vTile.x + 0.5) * int(uCells.x), c.y), 0).r;
}
vec4 bspline(float f) {
  float g = 1.0 - f;
  return vec4(g * g * g, 3.0 * f * f * f - 6.0 * f * f + 4.0, 3.0 * g * g * g - 6.0 * g * g + 4.0, f * f * f) / 6.0;
}
// Cubic smoothing, so contours are curves and never show the grid.
float heatAt(vec2 uv) {
  vec2 p = uv * uCells - 0.5;
  ivec2 c = ivec2(floor(p));
  vec4 wx = bspline(p.x - floor(p.x)), wy = bspline(p.y - floor(p.y));
  float v = 0.0;
  for (int j = 0; j < 4; j++)
    for (int i = 0; i < 4; i++) v += wx[i] * wy[j] * heatCell(c + ivec2(i - 1, j - 1));
  return v;
}
`;
const HEAT_FRAG = `
{
  float t = heatAt(vPlate.xy / vPlate.zw * 0.5 + 0.5);
  if (t < -0.5) discard;
  float x = clamp(t, 0.0, 0.999) * 6.0;
  int k = int(x);
  vec3 col = mix(uStops[k], uStops[k + 1], x - float(k));
  // Contours every twelfth of the ramp. Flat ground and very steep ground draw none.
  float c = t * 12.0 + 0.5, slope = perPx(t * 12.0);
  float dpr = max(1.0, uPx / max(1e-6, length(dFdx(vPlate.xy))));
  float line = 1.0 - smoothstep(0.1, 1.1, abs(fract(c) - 0.5) / slope / dpr);
  line *= smoothstep(0.0008, 0.004, slope * dpr) * (1.0 - smoothstep(0.12, 0.3, slope * dpr));
  col = mix(col, vec3(1.0), line * 0.42);
  // A clean, slightly rounded edge with a fine lit rim.
  vec2 q = abs(vPlate.xy) - vPlate.zw + 0.35;
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.35;
  float e = -d / perPx(d) / dpr;
  col = mix(col, vec3(1.0), 0.3 * (1.0 - smoothstep(0.8, 1.8, e)));
  // Blended in screen colour like the legend; the material turns linear back into screen colour.
  diffuseColor.rgb = mix(col / 12.92, pow((col + 0.055) / 1.055, vec3(2.4)), step(0.04045, col));
  diffuseColor.a *= vTile.y * smoothstep(0.0, 1.0, e);
}`;
