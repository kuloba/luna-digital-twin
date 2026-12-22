import { Html } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { BoxGeometry, type BufferGeometry, Color, CylinderGeometry, type Group, GreaterDepth, InstancedBufferAttribute, type InstancedMesh, type Material, Object3D, PlaneGeometry, SRGBColorSpace, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { formatDayTime, formatNumber } from "@/lib/format";
import { C, isDark, LINE, severityColor } from "@/lib/theme";
import { CUCUMBER_STAGES, edgeRates, RIPENESS_STAGES, stageIndex } from "@/sim/cv";
import { COMPARTMENTS, STATIONS, corridorPath, pointAlong, zoneAt } from "@/sim/layout";
import { twin, useTwin, type HeatLayer } from "@/sim/store";
import { type Alert, STAGES, type StageVisit } from "@/sim/types";
import { clockNow } from "@/lib/clock";
import { CLIMATE_SENSORS, bandT, HEAT_INFO, heatRange, rampRGB, sensorReadings } from "@/sim/climate-field";
import { scoutBotPos } from "@/sim/scout-bots";
import { HeatFloor } from "./HeatFloor";
import {
  beaconGeometry,
  beaconMaterial,
  calm,
  curveGeometry,
  curveMaterial,
  CURVES,
  curveUniforms,
  easeOut,
  FRAME,
  FRAME_FOOT,
  frameMaterial,
  frameUniforms,
  HEADS,
  nodeMaterial,
  ribbonGeometry,
  ribbonMaterial,
  type RibbonRun,
  type RibbonStyle,
  ribbonUniforms,
  syncView,
  travel,
} from "./strokes";
import { useLabelSlot } from "./Tags";

/* ------------------------------------------------------------------ */
/* Selection + hover marker                                           */
/* ------------------------------------------------------------------ */

export function SelectionMarker() {
  const selectedId = useTwin((s) => s.selectedId);
  const hoveredId = useTwin((s) => s.hoveredId);
  const plantId = useTwin((s) => s.plantId);
  // From the whole site, hovering kit outlines its zone instead (a click steps in), so no box here.
  const siteView = useTwin((s) => s.focus === "SITE");
  return (
    <group userData={{ noFocus: true }}>
      {plantId ? <PlantMarker plantId={plantId} /> : null}
      {hoveredId && hoveredId !== selectedId && !siteView ? <BoundingBox id={hoveredId} hover /> : null}
      {selectedId ? <BoundingBox id={selectedId} /> : null}
    </group>
  );
}

/** Overlays own their materials and geometry: hand the GPU memory back when they go. */
function useDispose(...things: (Material | BufferGeometry)[]) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => () => things.forEach((t) => t.dispose()), things);
}

/** A single plant keeps a pin (floor ring, mast and head) rather than a box; its weights hold at any zoom. */
function PlantMarker({ plantId }: { plantId: string }) {
  const p = useTwin((s) => s.sim.cv[plantId.slice(0, 2)]?.plants[plantId]);
  const [anchor, setEl] = useLabelSlot("plant", 4.8);
  const h = p?.seen.height ?? 3;
  if (!p) return null;
  const comp = plantId.slice(0, 2);
  const stages = comp === "G3" ? CUCUMBER_STAGES : RIPENESS_STAGES;
  const ripest = stages[stageIndex(Math.max(...p.seen.trusses.map((t) => t.ripeness)))].label.toLowerCase();
  return (
    <group position={[p.x, 0, p.z]}>
      <group ref={anchor} position={[0, h + 0.85, 0]}>
        <Html center zIndexRange={[31, 10]} style={{ pointerEvents: "none" }}>
          <div ref={setEl} className="spatial-tag spatial-tag--selected -translate-y-1/2">
            <span className="spatial-tag__dot" style={{ background: C.select }} />
            <span className="spatial-tag__id">{plantId}</span>
            <span className="spatial-tag__activity">
              {p.seen.trusses.length} trusses · ripest {ripest}
            </span>
          </div>
        </Html>
      </group>
      <Beacons items={[{ id: plantId, r: 0.75, h: h + 0.55, level: 3, color: C.select }]} through />
    </group>
  );
}

/**
 * Objects (kit, rows, rooms, tanks) are blue frames; places (zones, the campus)
 * are grey floor footprints (see ZonePicker). A frame is corner brackets joined
 * by fine edges over a soft footprint, and it settles onto the object as it
 * appears. Hovering draws it light and hidden by whatever stands in front;
 * selecting draws it full, and faintly through whatever stands in front, so it
 * reads on crops and machinery alike.
 */
function BoundingBox({ id, hover }: { id: string; hover?: boolean }) {
  const ref = useRef<Group>(null);
  const kind = useTwin((s) => s.sim.assets[id]?.kind);
  const rawSize = useTwin((s) => s.sim.assets[id]?.size);
  // A camera on a scout bot boxes the bot itself, not the old rail span.
  const size: [number, number, number] | undefined = kind === "CAMERA" && scoutBotPos[id] ? [0.84, 3.4, 1.5] : rawSize;
  const big = kind === "ROOM" || kind === "COMPARTMENT" || kind === "COLD_ROOM";
  const pad = big ? 0.25 : kind === "ROW" ? 0.2 : 0.4;
  const w = (size?.[0] ?? 0) / 2 + pad;
  const d = (size?.[2] ?? 0) / 2 + pad;
  const h = (size?.[1] ?? 0) + (big ? 0.1 : 0.35);
  const { u, front, behind } = useMemo(() => {
    const u = hover ? frameUniforms(LINE.hover + 0.25, 0.55, 0.12) : frameUniforms(LINE.select + 0.5, 0.6, 0.26);
    return {
      u,
      front: frameMaterial(u, { color: C.select, opacity: hover ? 0.8 : 1 }),
      behind: frameMaterial(u, { color: C.select, opacity: 0.42, depthTest: false }),
    };
  }, [hover]);
  useDispose(front, behind);
  useLayoutEffect(() => {
    u.uSize.value.set(w, h, d);
  }, [u, w, h, d]);
  const age = useRef(0);
  useEffect(() => {
    age.current = 0;
  }, [id]);
  useFrame(({ camera }, dt) => {
    syncView(camera);
    age.current += dt;
    u.uIn.value = calm() ? 1 : easeOut(Math.min(1, age.current / (hover ? 0.16 : 0.32)));
    const a = twin().sim.assets[id];
    if (!ref.current || !a) return;
    const bot = a.kind === "CAMERA" ? scoutBotPos[id] : undefined;
    if (a.kind === "AMR") {
      const p = amrPos(id);
      ref.current.position.set(p[0], FLOOR.frame, p[2]);
    } else ref.current.position.set(bot ? bot[0] : a.position[0], FLOOR.frame, bot ? bot[1] : a.position[2]);
  });
  if (!size || !kind) return null;
  return (
    <group ref={ref}>
      {hover ? null : <mesh geometry={FRAME} material={behind} renderOrder={6} frustumCulled={false} raycast={() => null} />}
      <mesh geometry={FRAME_FOOT} material={front} renderOrder={7} frustumCulled={false} raycast={() => null} />
    </group>
  );
}

/** Heights of the floor-hugging overlays: above every floor finish (up to 0.09) and never level with each other. */
const FLOOR = { frame: 0.115, beacon: 0.13, flow: 0.14, trace: 0.15 };

export function amrPos(id: string): [number, number, number] {
  const st = twin();
  const r = st.sim.amrs[id];
  if (!r) return st.sim.assets[id].position;
  if (!r.mission) return [r.at[0], 0, r.at[1]];
  const extra = Math.min(1.2, (clockNow() - st.sim.lastTickAt) / 1000) * r.speed;
  const p = pointAlong(r.mission.path, Math.min(r.mission.length, r.travelled + extra));
  return [p.x, 0, p.z];
}

/* ------------------------------------------------------------------ */
/* Alert beacons                                                      */
/* ------------------------------------------------------------------ */

const LEVEL: Record<Alert["severity"], number> = { INFO: 0, WARNING: 1, CRITICAL: 2 };

/**
 * One beacon per open alert: a slim column you can find from across the site,
 * and rings on the floor round the thing itself. Severity shows in the drawing
 * as well as the colour: critical has a second ring, a denser floor and a
 * quicker pulse; warning one slow pulse; one being resolved holds still.
 */
export function AlertBeacons() {
  const alerts = useTwin((s) => s.sim.alerts);
  const assets = twin().sim.assets;
  const items = alerts.flatMap<BeaconItem>((a) => {
    const asset = assets[a.assetId];
    if (a.status === "RESOLVED" || !asset) return [];
    const r = Math.max(1.6, Math.min(6, Math.max(asset.size[0], asset.size[2]) * 0.6));
    const resolving = a.status === "RESOLVING";
    return [{ id: a.assetId, r, h: Math.max(9, asset.size[1] + 4.5), level: resolving ? 0 : LEVEL[a.severity], color: resolving ? C.blue : severityColor[a.severity] }];
  });
  // Alerts keep full colour outside the focused zone: something going wrong elsewhere should still read.
  return <group userData={{ noFocus: true }}>{items.length ? <Beacons items={items} follow /> : null}</group>;
}

interface BeaconItem {
  id: string;
  r: number;
  h: number;
  level: number;
  color: string;
}

/** Every beacon in one draw. `follow` keeps each on its asset (robots move); `through` draws over whatever is in front. */
function Beacons({ items, follow, through }: { items: BeaconItem[]; follow?: boolean; through?: boolean }) {
  const ref = useRef<InstancedMesh>(null);
  const list = useRef(items);
  list.current = items;
  const n = items.length;
  const key = items.map((i) => `${i.id}:${i.r}:${i.h}:${i.level}:${i.color}`).join("|");
  const geo = useMemo(() => {
    const g = beaconGeometry();
    g.setAttribute("iB", new InstancedBufferAttribute(new Float32Array(n * 4), 4));
    return g;
  }, [n]);
  const time = useMemo(() => ({ uTime: { value: 0 } }), []);
  const mat = useMemo(() => beaconMaterial(time, { depthTest: !through }), [time, through]);
  useDispose(geo, mat);
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    const b = geo.attributes.iB as InstancedBufferAttribute;
    list.current.forEach((it, i) => {
      b.setXYZW(i, it.r, it.h, it.level, (i * 0.37) % 1);
      m.setColorAt(i, sensorCol.set(it.color));
      m.setMatrixAt(i, sensorObj.matrix.makeTranslation(0, FLOOR.beacon, 0));
    });
    b.needsUpdate = true;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [key, geo]);
  useFrame(({ camera, clock }) => {
    syncView(camera);
    time.uTime.value = calm() ? 0.9 : clock.elapsedTime;
    const m = ref.current;
    if (!m || !follow) return;
    const { assets } = twin().sim;
    for (let i = 0; i < list.current.length; i++) {
      const { id } = list.current[i];
      const a = assets[id];
      if (!a) continue;
      const p = a.kind === "AMR" ? amrPos(id) : a.position;
      m.setMatrixAt(i, sensorObj.matrix.makeTranslation(p[0], FLOOR.beacon, p[2]));
    }
    m.instanceMatrix.needsUpdate = true;
  });
  return <instancedMesh key={n} ref={ref} args={[geo, mat, n]} renderOrder={5} frustumCulled={false} raycast={() => null} />;
}

/* ------------------------------------------------------------------ */
/* Climate heat map                                                   */
/* ------------------------------------------------------------------ */

export { HEAT_INFO };

/**
 * The climate field on the floor of each space: blended from that space's
 * sensors (see sim/climate-field), painted against the space's own band so
 * green is on target, blue the low limit and red the high limit. In the
 * glasshouse the plants carry the colour (Glasshouse.tsx), so the floor there
 * only fills the aisles in, fainter.
 */
export function Heatmap() {
  const layer = useTwin((s) => s.layers.heat);
  if (!layer) return null;
  return (
    <group>
      <HeatFloor layer={layer} />
      <SensorMarks layer={layer} />
      <SensorTags layer={layer} />
    </group>
  );
}

/** A measuring box: bevelled housing, aspirator ring underneath, hanger on top. */
const SENSOR_BODY = (() => {
  const cyl = (r0: number, r1: number, h: number, y: number, n = 12) => new CylinderGeometry(r0, r1, h, n).translate(0, y, 0);
  const box = (w: number, h: number, d: number, y: number) => new BoxGeometry(w, h, d).translate(0, y, 0);
  return mergeGeometries([
    box(0.19, 0.07, 0.32, 0.055),
    box(0.15, 0.025, 0.28, 0.1),
    box(0.19, 0.07, 0.32, -0.055),
    cyl(0.075, 0.075, 0.05, -0.115),
    cyl(0.055, 0.065, 0.02, -0.148),
    cyl(0.018, 0.018, 0.05, 0.13, 6),
  ])!;
})();
/** Its lit band, round the waist of the housing, so the reading's colour shows from every side. */
const SENSOR_BAND = new BoxGeometry(0.2, 0.036, 0.33);

/**
 * The sensors themselves: a small white aspirated box per sensor, hung on a
 * wire at canopy height in the glasshouse, with a lit band in the colour of its
 * own reading. One instanced mesh for the boxes, one for the bands, one for the
 * wires. Hover a box for its reading.
 */
function SensorMarks({ layer }: { layer: Exclude<HeatLayer, null> }) {
  const boxes = useRef<InstancedMesh>(null);
  const dots = useRef<InstancedMesh>(null);
  const wires = useRef<InstancedMesh>(null);
  const [hover, setHover] = useState<number | null>(null);
  const tick = useTwin((s) => (hover === null ? 0 : s.sim.tick));

  useLayoutEffect(() => {
    const b = boxes.current;
    const dt = dots.current;
    const wr = wires.current;
    if (!b || !dt || !wr) return;
    CLIMATE_SENSORS.forEach((sn, i) => {
      sensorObj.rotation.set(0, 0, 0);
      sensorObj.position.set(sn.x, sn.y, sn.z);
      sensorObj.scale.set(1, 1, 1);
      sensorObj.updateMatrix();
      b.setMatrixAt(i, sensorObj.matrix);
      dt.setMatrixAt(i, sensorObj.matrix);
      // Canopy boxes hang from the trellis wire; the others are wall or post mounted.
      const top = sn.mount === "canopy" ? 4.1 : sn.y + 0.12;
      const len = Math.max(0.01, top - sn.y - 0.1);
      sensorObj.position.set(sn.x, sn.y + 0.1 + len / 2, sn.z);
      sensorObj.scale.set(1, len, 1);
      sensorObj.updateMatrix();
      wr.setMatrixAt(i, sensorObj.matrix);
    });
    for (const m of [b, dt, wr]) {
      m.instanceMatrix.needsUpdate = true;
      m.computeBoundingSphere();
    }
  }, []);

  useEffect(() => {
    const paint = () => {
      const dt = dots.current;
      if (!dt) return;
      const s = twin().sim;
      CLIMATE_SENSORS.forEach((sn, i) => {
        const list = sensorReadings(s, sn.region, layer);
        const r = list?.find((x) => x.sensor === sn);
        if (!r) {
          dt.setColorAt(i, sensorCol.set("#9aa3ab"));
          return;
        }
        const [cr, cg, cb] = rampRGB(bandT(r.value, heatRange(s, sn.region, layer)));
        dt.setColorAt(i, sensorCol.setRGB(cr / 255, cg / 255, cb / 255, SRGBColorSpace));
      });
      if (dt.instanceColor) dt.instanceColor.needsUpdate = true;
    };
    paint();
    return useTwin.subscribe((st, prev) => {
      if (st.sim !== prev.sim) paint();
    });
  }, [layer]);

  const hovered = hover !== null ? CLIMATE_SENSORS[hover] : undefined;
  const reading = useMemo(() => {
    if (!hovered) return null;
    const s = twin().sim;
    const pick = (k: Exclude<HeatLayer, null>) => sensorReadings(s, hovered.region, k)?.find((x) => x.sensor === hovered)?.value;
    return { main: pick(layer), temp: pick("temp"), rh: pick("rh"), vpd: pick("vpd") };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hovered, layer, tick]);

  return (
    <group>
      <instancedMesh
        ref={boxes}
        args={[SENSOR_BODY, undefined, CLIMATE_SENSORS.length]}
        onPointerOver={(e) => {
          e.stopPropagation();
          if (e.instanceId !== undefined) setHover(e.instanceId);
        }}
        onPointerOut={() => setHover(null)}
      >
        <meshStandardMaterial color="#e9edf0" roughness={0.45} />
      </instancedMesh>
      <instancedMesh ref={dots} args={[SENSOR_BAND, undefined, CLIMATE_SENSORS.length]} raycast={() => null}>
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={wires} args={[undefined, undefined, CLIMATE_SENSORS.length]} raycast={() => null}>
        <cylinderGeometry args={[0.008, 0.008, 1, 4]} />
        <meshBasicMaterial color="#8d969e" />
      </instancedMesh>
      {hovered && reading ? (
        <Html position={[hovered.x, hovered.y + 0.45, hovered.z]} center zIndexRange={[30, 0]} style={{ pointerEvents: "none" }}>
          <div className="panel rounded-md px-2 py-1 text-[11px] leading-tight whitespace-nowrap text-ink shadow-sm">
            <div className="font-medium">
              Sensor {hovered.id} · {MOUNT_LABEL[hovered.mount]}
            </div>
            <div className="text-ink-2 tabular">
              {fmt(reading.temp, 1)} °C · {fmt(reading.rh, 0)} % RH · {fmt(reading.vpd, 2)} kPa
              {layer === "co2" || layer === "ppfd" ? ` · ${fmt(reading.main, 0)} ${HEAT_INFO[layer].unit}` : ""}
            </div>
          </div>
        </Html>
      ) : null}
    </group>
  );
}

/**
 * A small tag on every sensor with its reading of the painted metric, in the
 * colour that reading paints. One full-canvas HTML layer holds all of them and
 * a per-frame pass moves them (no <Html> per tag); tags that would sit on one
 * already placed hide, the space in focus placing first, so the site view
 * thins out and a compartment shows every sensor.
 */
function SensorTags({ layer }: { layer: Exclude<HeatLayer, null> }) {
  const tick = useTwin((s) => s.sim.tick);
  const focus = useTwin((s) => s.focus);
  const sim = twin().sim;
  const els = useRef<(HTMLDivElement | null)[]>([]);
  const { camera, size } = useThree();
  const frame = useRef(0);
  const hud = useRef<DOMRect[]>([]);
  const info = HEAT_INFO[layer];
  const digits = layer === "vpd" ? 2 : layer === "temp" ? 1 : 0;
  const unit = layer === "temp" ? "°" : layer === "rh" ? "%" : "";
  const rows = useMemo(
    () =>
      CLIMATE_SENSORS.map((sn) => {
        const r = sensorReadings(sim, sn.region, layer)?.find((x) => x.sensor === sn);
        if (!r) return null;
        const [cr, cg, cb] = rampRGB(bandT(r.value, heatRange(sim, sn.region, layer)));
        return { text: `${r.value.toFixed(digits)}${unit}`, bg: `rgb(${cr},${cg},${cb})` };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tick, layer, sim],
  );
  // Sensors in the space in focus place first.
  const order = useMemo(() => {
    const inFocus = (i: number) => {
      const z = zoneAt(CLIMATE_SENSORS[i].x, CLIMATE_SENSORS[i].z);
      return z === focus ? 1 : 0;
    };
    return CLIMATE_SENSORS.map((_, i) => i).sort((a, b) => inFocus(b) - inFocus(a));
  }, [focus]);

  useFrame(() => {
    const n = frame.current++;
    if (n % 30 === 0)
      hud.current = [...document.querySelectorAll<HTMLElement>(".panel, [data-hud]")]
        .map((e) => e.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0);
    const placed: [number, number, number, number][] = [];
    for (const i of order) {
      const el = els.current[i];
      if (!el) continue;
      const sn = CLIMATE_SENSORS[i];
      tagV.set(sn.x, sn.y + 0.3, sn.z).project(camera);
      const sx = ((tagV.x + 1) / 2) * size.width;
      const sy = ((1 - tagV.y) / 2) * size.height;
      const w = el.offsetWidth || 34;
      const h = 16;
      const x0 = sx - w / 2 - 1;
      const y0 = sy - h - 1;
      const x1 = sx + w / 2 + 1;
      const y1 = sy + 1;
      let ok = tagV.z < 1 && sx > 0 && sx < size.width && sy > h && sy < size.height;
      if (ok) for (const r of placed) if (x0 < r[2] && x1 > r[0] && y0 < r[3] && y1 > r[1]) { ok = false; break; }
      if (ok) for (const r of hud.current) if (x0 < r.right && x1 > r.left && y0 < r.bottom && y1 > r.top) { ok = false; break; }
      if (ok) {
        placed.push([x0, y0, x1, y1]);
        el.style.transform = `translate3d(${Math.round(sx - w / 2)}px,${Math.round(sy - h)}px,0)`;
      }
      el.style.visibility = ok ? "visible" : "hidden";
    }
  });

  return (
    <Html fullscreen calculatePosition={(_o, _c, sz) => [sz.width / 2, sz.height / 2]} zIndexRange={[15, 0]} style={{ pointerEvents: "none" }}>
      <div aria-label={`${info.label} at each sensor`} style={{ position: "absolute", inset: 0, pointerEvents: "none", overflow: "hidden" }}>
        {CLIMATE_SENSORS.map((sn, i) =>
          rows[i] ? (
            <div
              key={sn.id}
              ref={(e) => {
                els.current[i] = e;
              }}
              title={`${sn.id} · ${info.label}`}
              style={{ position: "absolute", left: 0, top: 0, visibility: "hidden", background: rows[i]!.bg, height: 16, lineHeight: "16px", padding: "0 5px", borderRadius: 5, color: "#fff", fontSize: 10.5, fontWeight: 600, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums", boxShadow: "0 1px 2px rgba(0,0,0,.25)", willChange: "transform" }}
            >
              {rows[i]!.text}
            </div>
          ) : null,
        )}
      </div>
    </Html>
  );
}
const tagV = new Vector3();

const MOUNT_LABEL = { canopy: "canopy box", aisle: "aisle probe", chamber: "chamber probe", wall: "wall probe" } as const;
const fmt = (v: number | undefined, d: number) => (v === undefined ? "–" : v.toFixed(d));
const sensorObj = new Object3D();
const sensorCol = new Color();

/* ------------------------------------------------------------------ */
/* Batch trace                                                        */
/* ------------------------------------------------------------------ */

const STAGE_STATION: Record<string, string> = { SEEDING: "PROP", HARVEST: "HARV", QUALITY: "PACK", COLD_CHAIN: "DOCK" };

/** How far a route's way in and way out of a stage sit apart, so the two never paint over each other. */
const HAIRPIN = 0.4;
const NODE = { DONE: 0, ACTIVE: 1, PLANNED: 2 } as const;

/**
 * The batch's way through the building, lying on the floor. Ground covered is
 * a solid ribbon; the leg to where it is now is full strength with light
 * running along it; what is planned is a thinner line of short dashes. Where
 * equipment stands in front, the route shows faintly through it.
 */
export function TraceRoute() {
  const on = useTwin((s) => s.layers.trace);
  const route = useTwin((s) => s.sim.batches[s.batchId]?.route);
  const progress = useTwin((s) => Math.round((s.sim.batches[s.batchId]?.stageProgress ?? 0) * 100) / 100);
  const assets = useTwin((s) => s.sim.assets);
  const nodes = useMemo(() => {
    const nodes: { p: [number, number, number]; visit: StageVisit; n: number }[] = [];
    route?.forEach((v, n) => {
      const ids = v.assetIds.filter((id) => assets[id]);
      if (!ids.length) return;
      // Average the assets of this stage into one node.
      const x = ids.reduce((acc, id) => acc + assets[id].position[0], 0) / ids.length;
      const z = ids.reduce((acc, id) => acc + assets[id].position[2], 0) / ids.length;
      nodes.push({ p: [x, 0.25, z], visit: v, n: n + 1 });
    });
    return nodes;
  }, [route, assets]);
  if (!on || !route) return null;
  return (
    <group>
      {/* Data, not scenery: the route holds its colour outside the zone in focus and in ghost or isolate. */}
      <group userData={{ noFocus: true }}>{nodes.length ? <TracePath nodes={nodes} /> : null}</group>
      {nodes.map((n) => (
        <group key={n.n} position={n.p}>
          <TraceLabel visit={n.visit} n={n.n} progress={progress} />
        </group>
      ))}
    </group>
  );
}

function TracePath({ nodes }: { nodes: { p: [number, number, number]; visit: StageVisit }[] }) {
  // The sim hands out new objects every tick; only rebuild when the route itself changes.
  const key = nodes.map((n) => `${n.p[0].toFixed(2)},${n.p[2].toFixed(2)},${n.visit.stage},${n.visit.status}`).join("|");
  // Slate alone sinks into the dark floors; lifted, it keeps its hue and holds as a thin line.
  const planned = useMemo(() => `#${new Color(C.slateBlue).lerp(new Color("#ffffff"), isDark() ? 0.3 : 0).getHexString()}`, []);
  const { geo, dots } = useMemo(() => {
    const st: Record<StageVisit["status"], RibbonStyle> = {
      DONE: { color: C.lunaScan, px: 3.2, alpha: 0.66, packet: 0.35 },
      ACTIVE: { color: C.lunaScan, px: 4.4, alpha: 0.95, packet: 1 },
      PLANNED: { color: planned, px: 2.6, alpha: 0.95, dash: true, packet: 0.5 },
    };
    const door = (i: number) => STATIONS[STAGE_STATION[nodes[i].visit.stage] ?? "V2"]?.door[1] ?? -4;
    const runs: RibbonRun[] = [];
    for (let i = 1; i < nodes.length; i++) {
      const [ax, , az] = nodes[i - 1].p;
      const [bx, , bz] = nodes[i].p;
      // In on the near side of a stage, out on the far side: a small loop at the node instead of a doubled line.
      const from = i > 1 ? ax + Math.sign(ax - nodes[i - 2].p[0] || 1) * HAIRPIN : ax;
      const to = i < nodes.length - 1 ? bx - Math.sign(bx - ax || 1) * HAIRPIN : bx;
      // Nearer the middle of the corridor than the robots' lanes, so it never lies on top of their routes.
      const path = corridorPath([from, az], [from, door(i - 1)], [to, bz], [to, door(i)]).map(([x, z], k): [number, number] => [x, k === 2 || k === 3 ? z * 0.4 : z]);
      runs.push({ pts: [[ax, az], ...path, [bx, bz]], style: st[nodes[i].visit.status] });
    }
    return { geo: ribbonGeometry([runs], FLOOR.trace), dots: nodes.map((n) => ({ p: n.p, k: NODE[n.visit.status] })) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const { u, time, front, behind, nodeMat } = useMemo(() => {
    const u = ribbonUniforms(9);
    const time = { uTime: { value: 0 }, uPaper: { value: new Color(C.bg) } };
    return { u, time, front: ribbonMaterial(u), behind: ribbonMaterial(u, { opacity: 0.26, depthFunc: GreaterDepth }), nodeMat: nodeMaterial(time) };
  }, []);
  const quads = useMemo(() => {
    const g = NODE_QUAD.clone();
    g.setAttribute("iN", new InstancedBufferAttribute(new Float32Array(dots.map((d) => d.k)), 1));
    return g;
  }, [dots]);
  useDispose(geo);
  useDispose(quads);
  useDispose(front, behind, nodeMat);
  const inst = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = inst.current;
    if (!m) return;
    dots.forEach((d, i) => {
      m.setMatrixAt(i, sensorObj.matrix.makeTranslation(d.p[0], FLOOR.trace, d.p[2]));
      m.setColorAt(i, sensorCol.set(d.k === 0 ? C.green : d.k === 1 ? C.lunaScan : planned));
    });
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [dots, planned]);
  useFrame(({ camera, clock }) => {
    syncView(camera);
    u.uFlow.value = travel(clock.elapsedTime, 3.4);
    time.uTime.value = calm() ? 0.9 : clock.elapsedTime;
  });
  return (
    <group>
      <mesh geometry={geo} material={behind} renderOrder={4} frustumCulled={false} raycast={() => null} />
      <mesh geometry={geo} material={front} renderOrder={4} frustumCulled={false} raycast={() => null} />
      <instancedMesh key={dots.length} ref={inst} args={[quads, nodeMat, dots.length]} renderOrder={8} frustumCulled={false} raycast={() => null} />
    </group>
  );
}
const NODE_QUAD = new PlaneGeometry(2, 2);

/** A stage pin on the traced route: which step, and when it happened or will. */
function TraceLabel({ visit, n, progress }: { visit: StageVisit; n: number; progress: number }) {
  const st = STAGES.find((x) => x.key === visit.stage)!;
  const when = visit.status === "DONE" ? formatDayTime(visit.exitedAt) : visit.status === "ACTIVE" ? `now · ${formatNumber(progress * 100)} %` : formatDayTime(visit.enteredAt);
  // Stage pins outrank ordinary tags so the route always reads in order.
  const [anchorRef, setEl] = useLabelSlot(`trace:${visit.stage}`, 4.2);
  return (
    <group ref={anchorRef} position={[0, 3.6, 0]}>
      <Html center zIndexRange={[28, 10]} style={{ pointerEvents: "none" }}>
        <div ref={setEl} className={`trace-pin trace-pin--${visit.status.toLowerCase()}`}>
          <span className="trace-pin__n">{visit.status === "DONE" ? "✓" : n}</span>
          <span className="trace-pin__stage">{st.short}</span>
          <span className="trace-pin__when">{when}</span>
        </div>
      </Html>
    </group>
  );
}

/* ------------------------------------------------------------------ */
/* AMR flow paths                                                     */
/* ------------------------------------------------------------------ */

/** Each loaded robot's way to its drop-off: live ahead of it, spent behind it. One draw for the fleet. */
export function FlowPaths() {
  const on = useTwin((s) => s.layers.flows);
  const key = useTwin((s) =>
    Object.values(s.sim.amrs)
      .map((r) => (r.mission && r.state === "TRANSPORTING" ? `${r.id}:${r.mission.id}` : ""))
      .filter(Boolean)
      .join(","),
  );
  return on && key ? <FlowRibbons key={key} ids={key.split(",").map((k) => k.split(":")[0])} /> : null;
}

function FlowRibbons({ ids }: { ids: string[] }) {
  const { geo, u, mat } = useMemo(() => {
    const strips = ids.flatMap<RibbonRun[]>((id, i) => {
      const path = twin().sim.amrs[id]?.mission?.path;
      return path ? [[{ pts: path, style: { color: C.amber, px: 2, alpha: 0.5, packet: 0.7, head: i % HEADS } }]] : [];
    });
    const u = ribbonUniforms(6);
    return { geo: ribbonGeometry(strips, FLOOR.flow, 0.9), u, mat: ribbonMaterial(u) };
    // Mounted afresh for every new set of missions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useDispose(geo, mat);
  useFrame(({ camera, clock }) => {
    syncView(camera);
    u.uFlow.value = travel(clock.elapsedTime, 2.8);
    const { amrs, lastTickAt } = twin().sim;
    const extra = Math.min(1.2, (clockNow() - lastTickAt) / 1000);
    for (let i = 0; i < ids.length && i < HEADS; i++) {
      const r = amrs[ids[i]];
      if (r?.mission) u.uHead.value[i] = Math.min(r.mission.length, r.travelled + extra * r.speed);
    }
  });
  return <mesh geometry={geo} material={mat} userData={{ noFocus: true }} renderOrder={3} frustumCulled={false} raycast={() => null} />;
}

/* ------------------------------------------------------------------ */
/* Edge data flow                                                     */
/* ------------------------------------------------------------------ */

const EDGE_AT = new Vector3(-2.75, 2.25, 31.1);
const UPLINK_TOP = new Vector3(-2.75, 13.5, 31.1);

const STREAMS = COMPARTMENTS.slice(0, CURVES - 1);

/**
 * The bandwidth story, drawn where it happens. While EDGE-01 is selected,
 * a heavy amber stream runs from each camera rail into the edge node (the
 * images, which never leave), and a hairline rises from it to the uplink
 * (the few kilobits of plant state that do).
 */
export function EdgeFlow() {
  const on = useTwin((s) => s.selectedId === "EDGE-01");
  if (!on) return null;
  return (
    <group userData={{ noFocus: true }}>
      <EdgeCurves />
      <Uplink />
    </group>
  );
}

/** The rail streams and the uplink, all in one draw. */
function EdgeCurves() {
  const { geo, u, mat } = useMemo(() => {
    const stream: RibbonStyle = { color: "#ee9a2c", px: 4.5, alpha: 0.62, packet: 0.75 };
    const u = curveUniforms(4.5);
    STREAMS.forEach((_, i) => u.uB.value[i].copy(EDGE_AT));
    u.uA.value[STREAMS.length].copy(EDGE_AT);
    u.uM.value[STREAMS.length].lerpVectors(EDGE_AT, UPLINK_TOP, 0.5);
    u.uB.value[STREAMS.length].copy(UPLINK_TOP);
    return { geo: curveGeometry([...STREAMS.map(() => stream), { color: "#2f6fc4", px: 1.8, alpha: 0.85, packet: 0.8 }]), u, mat: curveMaterial(u, { depthTest: false }) };
  }, []);
  useDispose(geo, mat);
  useFrame(({ camera, clock }) => {
    syncView(camera);
    u.uFlow.value = travel(clock.elapsedTime, 2);
    for (let i = 0; i < STREAMS.length; i++) {
      const c = twin().sim.cv[STREAMS[i].id];
      if (!c) continue;
      // Follow the gantry along its rail; the stream leaves from the rail's front end.
      const [x0, , x1] = STREAMS[i].bounds;
      const a = u.uA.value[i].set(x0 + 0.4 + c.scan * (x1 - x0 - 0.8), 4.1, 30.6);
      u.uM.value[i].set((a.x + EDGE_AT.x) / 2, 8, (a.z + EDGE_AT.z) / 2 + 2);
    }
  });
  return <mesh geometry={geo} material={mat} renderOrder={6} frustumCulled={false} raycast={() => null} />;
}

function Uplink() {
  const rates = useTwin((s) => Math.round(edgeRates(s.sim.cv).syncKbps * 10));
  const raw = useTwin((s) => Math.round(edgeRates(s.sim.cv).rawMbps));
  const [anchor, setEl] = useLabelSlot("edge:uplink", 4.6);
  return (
    <group>
      <group ref={anchor} position={UPLINK_TOP}>
        <Html center zIndexRange={[29, 10]} style={{ pointerEvents: "none" }}>
          <div ref={setEl} className="flow-chip">
            <span className="flow-chip__row">
              <span className="flow-chip__dot" style={{ background: "#3f7fd6" }} />
              Uplink · <b>{formatNumber(rates / 10, 1)} kbps</b> of plant state
            </span>
            <span className="flow-chip__row flow-chip__row--muted">
              <span className="flow-chip__dot" style={{ background: C.luna }} />
              Photos stay on site · would need {formatNumber(raw)} Mbps
            </span>
          </div>
        </Html>
      </group>
    </group>
  );
}
