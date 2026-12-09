import { Html } from "@react-three/drei";
import type { ThreeEvent } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, DodecahedronGeometry, EdgesGeometry, Float32BufferAttribute, type InstancedMesh, Matrix4, Object3D, Quaternion, Vector3 } from "three";
import { cn } from "@/lib/format";
import { C, shadeLight } from "@/lib/theme";
import { useTwin } from "@/sim/store";
import { CROP, climate, rowStates, type RowState } from "@/barrie/sim";
import {
  BENCH,
  CART,
  cartXs,
  COLUMN_SIZE,
  COLUMNS,
  DOORS,
  FRAME,
  ftIn,
  HUSKY,
  IN,
  OVERHEAD,
  ROOM,
  ROW_PITCH,
  ROWS,
  RUNS,
  TABLE,
  TOWER,
  towerSlots,
  type RowSpec,
} from "@/barrie/spec";
import { useBarrie } from "@/barrie/store";

/*
 * Barrie GY1 built from its drawings. Plan inches → world metres, turned 180°
 * so the doors' wall sits at the back of the default 3D view and the plan's
 * left side stays on the left.
 */
const X = (px: number) => (ROOM.width / 2 - px) * IN;
const Z = (py: number) => (ROOM.depth / 2 - py) * IN;
const Y = (inches: number) => inches * IN;

const COL = {
  husky: "#2b2e33",
  huskyDeck: "#3d4148",
  pipe: "#f4f6f7",
  tower: "#f7f8f8",
  towerSlot: "#2a2f35",
  cart: "#d9dee3",
  caster: "#1c1e21",
  water: "#25b4e6",
  hose: "#1d2024",
  glow: "#ffe3f6",
  tray: "#24272b",
  seedling: "#8bc56d",
  cardboard: "#d6a66a",
  bench: "#e9edf1",
  table: "#c9cfd6",
  door: "#cfd6dd",
  overhead: "#8fa3c9",
  column: "#b98a6a",
};

const tmp = new Object3D();
const up = new Vector3(0, 1, 0);

/** A box between two plan points (inches), `t` thick, from y0 up h. */
function Segment({ a, b, h, t, y0 = 0, color, edges = true, cast = true }: { a: [number, number]; b: [number, number]; h: number; t: number; y0?: number; color: string; edges?: boolean; cast?: boolean }) {
  const ax = X(a[0]), az = Z(a[1]), bx = X(b[0]), bz = Z(b[1]);
  const len = Math.hypot(bx - ax, bz - az);
  const rot = Math.atan2(-(bz - az), bx - ax);
  const geo = useMemo(() => new BoxGeometry(len, Y(h), Y(t)), [len, h, t]);
  const edge = useMemo(() => (edges ? new EdgesGeometry(geo) : null), [geo, edges]);
  return (
    <mesh position={[(ax + bx) / 2, Y(y0 + h / 2), (az + bz) / 2]} rotation={[0, rot, 0]} geometry={geo} castShadow={cast} receiveShadow>
      <meshStandardMaterial color={shadeLight(color)} roughness={0.85} />
      {edge ? (
        <lineSegments geometry={edge}>
          <lineBasicMaterial color={C.wallEdge} />
        </lineSegments>
      ) : null}
    </mesh>
  );
}

/** Axis-aligned plan box: x0..x1 × y0..y1 (plan inches), z from `bottom` up `h`. */
function PlanBox({ x0, x1, y0, y1, bottom = 0, h, color, edges = true, emissive, cast = true, opacity = 1 }: { x0: number; x1: number; y0: number; y1: number; bottom?: number; h: number; color: string; edges?: boolean; emissive?: number; cast?: boolean; opacity?: number }) {
  const w = Math.abs(X(x1) - X(x0)), d = Math.abs(Z(y1) - Z(y0));
  const geo = useMemo(() => new BoxGeometry(w, Y(h), d), [w, h, d]);
  const edge = useMemo(() => (edges ? new EdgesGeometry(geo) : null), [geo, edges]);
  return (
    <mesh position={[(X(x0) + X(x1)) / 2, Y(bottom + h / 2), (Z(y0) + Z(y1)) / 2]} geometry={geo} castShadow={cast && opacity === 1} receiveShadow>
      <meshStandardMaterial
        color={shadeLight(color)}
        roughness={0.8}
        emissive={emissive ? color : "#000000"}
        emissiveIntensity={emissive ?? 0}
        toneMapped={!emissive}
        transparent={opacity < 1}
        opacity={opacity}
      />
      {edge ? (
        <lineSegments geometry={edge}>
          <lineBasicMaterial color={C.wallEdge} transparent opacity={0.7} />
        </lineSegments>
      ) : null}
    </mesh>
  );
}

/* ------------------------------------------------------------------ */
/* Instancing helper                                                  */
/* ------------------------------------------------------------------ */

type Inst = { m: Matrix4; c?: string };

function Instances({ items, geometry, color, emissive = 0, roughness = 0.75, cast = true, flat = false }: { items: Inst[]; geometry: BufferGeometry; color: string; emissive?: number; roughness?: number; cast?: boolean; flat?: boolean }) {
  const ref = useRef<InstancedMesh>(null);
  const perColor = items.some((i) => i.c);
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    const col = new Color();
    items.forEach((it, i) => {
      m.setMatrixAt(i, it.m);
      if (perColor) m.setColorAt(i, col.set(shadeLight(it.c ?? color)));
    });
    m.count = items.length;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.computeBoundingSphere();
  }, [items, perColor, color]);
  if (!items.length) return null;
  return (
    <instancedMesh key={items.length} ref={ref} args={[geometry, undefined, items.length]} castShadow={cast} receiveShadow>
      <meshStandardMaterial
        color={perColor ? "#ffffff" : shadeLight(color)}
        roughness={roughness}
        emissive={emissive ? color : "#000000"}
        emissiveIntensity={emissive}
        toneMapped={!emissive}
        flatShading={flat}
      />
    </instancedMesh>
  );
}

const unitBox = new BoxGeometry(1, 1, 1);
const unitCyl = new CylinderGeometry(0.5, 0.5, 1, 10);
const wheelCyl = new CylinderGeometry(1, 1, 1, 14);
const leafGeo = new DodecahedronGeometry(1, 0);

/** A box instance centred at (x, y, z) world with size (w, h, d) metres and a y-rotation. */
function boxM(x: number, y: number, z: number, w: number, h: number, d: number, rx = 0, ry = 0, rz = 0) {
  tmp.position.set(x, y, z);
  tmp.rotation.set(rx, ry, rz);
  tmp.scale.set(w, h, d);
  tmp.updateMatrix();
  return tmp.matrix.clone();
}

/** A cylinder instance from a to b (world), radius r. */
const q = new Quaternion();
function pipeM(a: Vector3, b: Vector3, r: number) {
  const dir = b.clone().sub(a);
  const len = dir.length();
  q.setFromUnitVectors(up, dir.normalize());
  return new Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new Vector3(r * 2, len, r * 2));
}
const P = (px: number, inches: number, py: number) => new Vector3(X(px), Y(inches), Z(py));

/* ------------------------------------------------------------------ */
/* The room                                                           */
/* ------------------------------------------------------------------ */

export function BarrieRoom() {
  return (
    <group>
      <Shell />
      <Husky />
      <Racks />
      <Plumbing />
      <RowPicker />
      <Labels />
    </group>
  );
}

/** Floor, walls with the doors and overhead opening, columns, table and bench. */
function Shell() {
  const W = ROOM.width, D = ROOM.depth, H = ROOM.height, t = ROOM.wall, tt = ROOM.topWall;
  // The two walls nearest the default camera are cut low so the room reads like the plan.
  const low = 30;
  const leafW = (DOORS.x1 - DOORS.x0) / 2;
  const open = (50 * Math.PI) / 180;
  return (
    <group>
      {/* Slab */}
      <PlanBox x0={-t - 18} x1={W + t + 18} y0={-tt - 18} y1={D + t + 18} bottom={-4} h={4} color={C.slab} edges={false} cast={false} />
      <PlanBox x0={0} x1={W} y0={0} y1={D} bottom={0} h={0.3} color={theme() === "dark" ? "#2a3542" : "#eceff2"} edges={false} cast={false} />
      {/* Doors' wall (back): solid either side of the doors and the overhead opening, headers above */}
      <Segment a={[-t, -tt / 2]} b={[DOORS.x0, -tt / 2]} h={H} t={tt} color={C.wall} />
      <Segment a={[DOORS.x0, -tt / 2]} b={[DOORS.x1, -tt / 2]} y0={DOORS.height} h={H - DOORS.height} t={tt} color={C.wall} />
      <Segment a={[DOORS.x1, -tt / 2]} b={[OVERHEAD.x0, -tt / 2]} h={H} t={tt} color={C.wall} />
      <Segment a={[OVERHEAD.x0, -tt / 2]} b={[OVERHEAD.x1, -tt / 2]} y0={OVERHEAD.height} h={H - OVERHEAD.height} t={tt} color={C.wall} />
      <Segment a={[OVERHEAD.x0, -tt * 0.75]} b={[OVERHEAD.x1, -tt * 0.75]} h={OVERHEAD.height} t={2} color={COL.overhead} />
      <Segment a={[OVERHEAD.x1, -tt / 2]} b={[W + t, -tt / 2]} h={H} t={tt} color={C.wall} />
      {/* Right wall (back right), full height */}
      <Segment a={[W + t / 2, -tt]} b={[W + t / 2, D + t]} h={H} t={t} color={C.wall} />
      {/* Near walls, cut low */}
      <Segment a={[-t / 2, -tt]} b={[-t / 2, D + t]} h={low} t={t} color={C.wall} />
      <Segment a={[-t, D + t / 2]} b={[W + t, D + t / 2]} h={low} t={t} color={C.wall} />
      {/* Double door, both leaves swung in ~50° as drawn */}
      <Segment a={[DOORS.x0, 1]} b={[DOORS.x0 + leafW * Math.cos(open), 1 + leafW * Math.sin(open)]} h={DOORS.height} t={1.75} color={COL.door} />
      <Segment a={[DOORS.x1, 1]} b={[DOORS.x1 - leafW * Math.cos(open), 1 + leafW * Math.sin(open)]} h={DOORS.height} t={1.75} color={COL.door} />
      {/* Columns */}
      {COLUMNS.map((c, i) => (
        <PlanBox key={i} x0={c.px - COLUMN_SIZE / 2} x1={c.px + COLUMN_SIZE / 2} y0={c.py - COLUMN_SIZE / 2} y1={c.py + COLUMN_SIZE / 2} h={H} color={COL.column} />
      ))}
      {/* Work table in the centre aisle */}
      <PlanBox x0={TABLE.x0} x1={TABLE.x1} y0={TABLE.y0} y1={TABLE.y1} bottom={TABLE.height - 1.5} h={1.5} color={COL.table} />
      {[
        [TABLE.x0 + 2, TABLE.y0 + 2],
        [TABLE.x1 - 2, TABLE.y0 + 2],
        [TABLE.x0 + 2, TABLE.y1 - 2],
        [TABLE.x1 - 2, TABLE.y1 - 2],
      ].map(([x, y], i) => (
        <PlanBox key={i} x0={x - 0.8} x1={x + 0.8} y0={y - 0.8} y1={y + 0.8} h={TABLE.height - 1.5} color={C.steelLight} edges={false} />
      ))}
      {/* Three-bay sink / dosing bench by the door */}
      <PlanBox x0={BENCH.x0} x1={BENCH.x1} y0={BENCH.y0} y1={BENCH.y1} h={BENCH.height} color={COL.bench} />
      {Array.from({ length: BENCH.bays }, (_, i) => {
        const bw = (BENCH.x1 - BENCH.x0) / BENCH.bays;
        return <PlanBox key={i} x0={BENCH.x0 + i * bw + 3} x1={BENCH.x0 + (i + 1) * bw - 3} y0={BENCH.y0 + 3} y1={BENCH.y1 - 3} bottom={BENCH.height - 0.5} h={0.8} color={C.steelLight} edges={false} cast={false} />;
      })}
    </group>
  );
}
const theme = () => useTwin.getState().theme;

/** Three Husky units against the doors' wall: uprights, four shelves, 4' seedling tubes and trays. */
function Husky() {
  const lightsOn = useLightsOn();
  const { uprights, beams, decks, tubes, trays, mats } = useMemo(() => {
    const uprights: Inst[] = [], beams: Inst[] = [], decks: Inst[] = [], tubes: Inst[] = [], trays: Inst[] = [], mats: Inst[] = [];
    const uw = (HUSKY.x1 - HUSKY.x0) / HUSKY.units;
    const u = HUSKY.upright;
    for (let k = 0; k < HUSKY.units; k++) {
      const x0 = HUSKY.x0 + k * uw, x1 = x0 + uw;
      for (const px of [x0 + u / 2, x1 - u / 2])
        for (const py of [u / 2 + 1, HUSKY.depth - u / 2]) uprights.push({ m: boxM(X(px), Y(HUSKY.height / 2), Z(py), Y(u), Y(HUSKY.height), Y(u)) });
      const cx = X((x0 + x1) / 2);
      const span = Y(uw - 2 * u);
      HUSKY.shelves.forEach((h, si) => {
        for (const py of [u / 2 + 1, HUSKY.depth - u / 2]) beams.push({ m: boxM(cx, Y(h), Z(py), span, Y(3), Y(1.8)) });
        decks.push({ m: boxM(cx, Y(h + 1.4), Z(HUSKY.depth / 2 + 0.5), span, Y(0.6), Y(HUSKY.depth - u)) });
        // 1020 trays (21" × 11"), three along and two deep, on the three lit shelves.
        if (si < 3)
          for (let a = 0; a < 3; a++)
            for (let b = 0; b < 2; b++) {
              const tx = x0 + u + 2 + a * ((uw - 2 * u - 4) / 3) + (uw - 2 * u - 4) / 6;
              const ty = 5 + b * 12 + 6;
              trays.push({ m: boxM(X(tx), Y(h + 1.7 + 1.2), Z(ty), Y(21), Y(2.4), Y(11)) });
              mats.push({ m: boxM(X(tx), Y(h + 1.7 + 2.6), Z(ty), Y(20), Y(0.8 + 0.6 * ((a + b + k + si) % 3)), Y(10)) });
            }
      });
      HUSKY.lights.forEach((h) => {
        for (const py of [HUSKY.depth * 0.33, HUSKY.depth * 0.67]) tubes.push({ m: boxM(cx, Y(h), Z(py), Y(HUSKY.lightLength), Y(1.1), Y(1.1)) });
      });
    }
    return { uprights, beams, decks, tubes, trays, mats };
  }, []);
  const mid = HUSKY.x0 + ((HUSKY.x1 - HUSKY.x0) / HUSKY.units) * 1.5;
  return (
    <group>
      <Instances items={uprights} geometry={unitBox} color={COL.husky} roughness={0.6} />
      <Instances items={beams} geometry={unitBox} color={COL.husky} roughness={0.6} />
      <Instances items={decks} geometry={unitBox} color={COL.huskyDeck} cast={false} />
      <Instances items={trays} geometry={unitBox} color={COL.tray} />
      <Instances items={mats} geometry={unitBox} color={COL.seedling} flat />
      <Instances items={tubes} geometry={unitBox} color={lightsOn ? "#ffffff" : "#c9ccd1"} emissive={lightsOn ? 1.2 : 0} cast={false} />
      {/* Boxes under the middle unit, as in the elevation */}
      <PlanBox x0={mid - 26} x1={mid - 2} y0={6} y1={26} h={11} color={COL.cardboard} />
      <PlanBox x0={mid + 2} x1={mid + 26} y0={6} y1={26} h={11} color={COL.cardboard} />
    </group>
  );
}

function useLightsOn() {
  const [on, setOn] = useState(() => climate().lights);
  useEffect(() => {
    const t = setInterval(() => setOn(climate().lights), 5000);
    return () => clearInterval(t);
  }, []);
  return on;
}

/** Row state that only changes when a row's look changes (growth steps of 2%). */
function useRows() {
  const [rows, setRows] = useState<RowState[]>(() => rowStates());
  useEffect(() => {
    const t = setInterval(() => {
      const next = rowStates();
      setRows((prev) => (prev.every((p, i) => Math.round(p.growth * 50) === Math.round(next[i].growth * 50)) ? prev : next));
    }, 10_000);
    return () => clearInterval(t);
  }, []);
  return rows;
}

const TOWER_TILT = Math.atan2(TOWER.spreadFoot - TOWER.spreadTop, TOWER.length);

/** LightRack frames, the mobile A-frame carts, towers and their crop. */
function Racks() {
  const rows = useRows();
  const lightsOn = useLightsOn();
  const frame = useMemo(() => {
    const posts: Inst[] = [], rails: Inst[] = [], glow: Inst[] = [];
    for (const r of ROWS) {
      if (r.kind !== "frame") continue;
      const y0 = r.cy - FRAME.depth / 2, y1 = r.cy + FRAME.depth / 2;
      const p = FRAME.pipe;
      for (const px of [r.x0, r.x1]) for (const py of [y0, y1]) posts.push({ m: boxM(X(px), Y(FRAME.height / 2), Z(py), Y(p), Y(FRAME.height), Y(p)) });
      // Feet (the L plates at each corner in plan)
      for (const px of [r.x0, r.x1]) rails.push({ m: boxM(X(px), Y(p / 2), Z(r.cy), Y(p * 1.4), Y(p), Y(FRAME.depth + 6)) });
      // Top rails: both long sides and the two ends; a second rail just under, as drawn.
      for (const py of [y0, y1]) {
        rails.push({ m: boxM(X((r.x0 + r.x1) / 2), Y(FRAME.height), Z(py), Y(FRAME.length + p), Y(p), Y(p)) });
        rails.push({ m: boxM(X((r.x0 + r.x1) / 2), Y(FRAME.height - 3), Z(py), Y(FRAME.length), Y(p * 0.8), Y(p * 0.8)) });
      }
      for (const px of [r.x0, r.x1]) rails.push({ m: boxM(X(px), Y(FRAME.height), Z(r.cy), Y(p), Y(p), Y(FRAME.depth)) });
      // ZipGlow bars hang on both long sides, one between each pair of tower columns.
      const zTop = TOWER.foot + TOWER.plantStart + FRAME.glowLength;
      for (const py of [y0 + 5, y1 - 5])
        for (let i = 0; i < FRAME.glowPerSide; i++) {
          const px = r.x0 + (FRAME.length / FRAME.glowPerSide) * (i + 0.5);
          glow.push({ m: boxM(X(px), Y(zTop - FRAME.glowLength / 2), Z(py), Y(1.2), Y(FRAME.glowLength), Y(2.4)) });
          rails.push({ m: boxM(X(px), Y((zTop + FRAME.height) / 2), Z(py), Y(0.3), Y(FRAME.height - zTop), Y(0.3)) });
        }
    }
    return { posts, rails, glow };
  }, []);

  const carts = useMemo(() => {
    const decks: Inst[] = [], wheels: Inst[] = [], forks: Inst[] = [], aframe: Inst[] = [], gutters: Inst[] = [];
    const hTop = TOWER.foot + TOWER.length;
    for (const r of ROWS)
      for (const cx of cartXs(r)) {
        const mx = X(cx + CART.length / 2);
        decks.push({ m: boxM(mx, Y(CART.deck), Z(r.cy), Y(CART.length), Y(1.5), Y(CART.base)) });
        for (const px of [cx + 3, cx + CART.length - 3])
          for (const py of [r.cy - CART.base / 2 + 3, r.cy + CART.base / 2 - 3]) {
            wheels.push({ m: boxM(X(px), Y(CART.wheel / 2), Z(py), Y(CART.wheel / 2), Y(1.4), Y(CART.wheel / 2), 0, 0, Math.PI / 2) });
            forks.push({ m: boxM(X(px), Y((CART.wheel + CART.deck) / 2), Z(py), Y(1.6), Y(CART.deck - CART.wheel / 2), Y(1.6)) });
          }
        // A-frame ends and ridge, carrying the towers
        for (const px of [cx + 1, cx + CART.length - 1])
          for (const f of [-1, 1]) {
            const a = P(px, CART.deck, r.cy + f * (CART.base / 2 - 1));
            const b = P(px, hTop + 2, r.cy + f * TOWER.spreadTop * 0.5);
            aframe.push({ m: pipeM(a, b, Y(0.8)) });
          }
        aframe.push({ m: pipeM(P(cx + 1, hTop + 2, r.cy), P(cx + CART.length - 1, hTop + 2, r.cy), Y(0.9)) });
        // Catch gutters under each face
        for (const f of [-1, 1]) gutters.push({ m: boxM(mx, Y(TOWER.foot - 2), Z(r.cy + f * TOWER.spreadFoot), Y(CART.length - 2), Y(3), Y(4)) });
      }
    return { decks, wheels, forks, aframe, gutters };
  }, []);

  const crop = useMemo(() => {
    const towers: Inst[] = [], slots: Inst[] = [], leaves: Inst[] = [];
    const s = TOWER.size;
    for (const st of rows) {
      const r = st.row;
      const c = CROP[st.crop];
      let n = 0;
      for (const cx of cartXs(r))
        for (const t of towerSlots(cx)) {
          const planted = n++ >= CART.perRow * CART.towers - st.towersPlanted;
          // Foot and top of the leaning tower (plan y) → world
          const yFoot = r.cy + t.face * TOWER.spreadFoot;
          const yTop = r.cy + t.face * TOWER.spreadTop;
          const foot = P(t.px, TOWER.foot, yFoot);
          const top = P(t.px, TOWER.foot + TOWER.length, yTop);
          const axis = top.clone().sub(foot).normalize();
          const tilt = Math.sign(top.z - foot.z) * TOWER_TILT;
          const mid = foot.clone().add(top).multiplyScalar(0.5);
          towers.push({ m: boxM(mid.x, mid.y, mid.z, Y(s), Y(TOWER.length), Y(s), tilt) });
          // The open slot faces out (away from the cart's centreline).
          const out = Math.sign(foot.z - Z(r.cy));
          const sm = mid.clone().add(new Vector3(0, 0, out * Y(s / 2 + 0.05)));
          slots.push({ m: boxM(sm.x, sm.y, sm.z, Y(1.1), Y(TOWER.length - 6), Y(0.2), tilt) });
          if (!planted) continue;
          for (let k = 0; k < TOWER.sites; k++) {
            const along = TOWER.plantStart + (TOWER.plantZone / (TOWER.sites - 1)) * k;
            const p = foot.clone().addScaledVector(axis, Y(along));
            // Leaf size: seedling plug → full head, with a little per-site variation.
            const v = ((k * 7 + n * 13) % 9) / 9;
            const rIn = 1.1 + 4.4 * Math.pow(st.growth, 0.85) * (0.85 + 0.3 * v);
            p.z += out * Y(s / 2 + rIn * 0.55);
            p.x += Y((k % 2 ? 1 : -1) * 0.8);
            tmp.position.copy(p);
            tmp.rotation.set(v * 2, k * 1.3 + n, v);
            tmp.scale.set(Y(rIn * 1.15), Y(rIn * 0.8), Y(rIn));
            tmp.updateMatrix();
            const red = st.crop === "Red oakleaf" && v > 0.35;
            leaves.push({ m: tmp.matrix.clone(), c: red ? c.leaf : v > 0.5 ? c.leaf2 : st.crop === "Red oakleaf" ? c.leaf2 : c.leaf });
          }
        }
    }
    return { towers, slots, leaves };
  }, [rows]);

  return (
    <group>
      <Instances items={frame.posts} geometry={unitBox} color={COL.pipe} />
      <Instances items={frame.rails} geometry={unitBox} color={COL.pipe} />
      <Instances items={frame.glow} geometry={unitBox} color={lightsOn ? COL.glow : "#d8d2dc"} emissive={lightsOn ? 1.4 : 0} cast={false} />
      <Instances items={carts.decks} geometry={unitBox} color={COL.cart} />
      <Instances items={carts.forks} geometry={unitBox} color={C.steel} cast={false} />
      <Instances items={carts.wheels} geometry={wheelCyl} color={COL.caster} cast={false} />
      <Instances items={carts.aframe} geometry={unitCyl} color={COL.pipe} />
      <Instances items={carts.gutters} geometry={unitBox} color={COL.pipe} />
      <Instances items={crop.towers} geometry={unitBox} color={COL.tower} />
      <Instances items={crop.slots} geometry={unitBox} color={COL.towerSlot} cast={false} />
      <Instances items={crop.leaves} geometry={leafGeo} color={C.green} roughness={0.9} flat />
    </group>
  );
}

/** Supply: trunk along the doors' wall and down both side aisles, a header over every row, a hose to every tower; return under the carts. */
const HEADER = 119;
function Plumbing() {
  const { pipes, hoses } = useMemo(() => {
    const pipes: Inst[] = [], hoses: Inst[] = [];
    const r1 = Y(1.0);
    const trunkY = 6;
    const lx = 18, rx = ROOM.width - 18;
    const last = Math.max(...ROWS.map((r) => r.cy));
    // From the bench up to the ceiling run
    pipes.push({ m: pipeM(P((BENCH.x0 + BENCH.x1) / 2, BENCH.height, trunkY), P((BENCH.x0 + BENCH.x1) / 2, HEADER, trunkY), r1) });
    pipes.push({ m: pipeM(P(lx, HEADER, trunkY), P(rx, HEADER, trunkY), r1) });
    pipes.push({ m: pipeM(P(lx, HEADER, trunkY), P(lx, HEADER, last), r1) });
    pipes.push({ m: pipeM(P(rx, HEADER, trunkY), P(rx, HEADER, last), r1) });
    for (const r of ROWS) {
      const from = r.side === "L" ? lx : r.x0;
      const to = r.side === "L" ? r.x1 : rx;
      pipes.push({ m: pipeM(P(from, HEADER, r.cy), P(to, HEADER, r.cy), Y(0.75)) });
      // Return line under the deck back to the bench side
      pipes.push({ m: pipeM(P(r.x0 + 4, CART.deck - 3, r.cy), P(r.x1 - 4, CART.deck - 3, r.cy), Y(0.75)) });
      for (const cx of cartXs(r))
        for (const t of towerSlots(cx)) {
          const topY = r.cy + t.face * TOWER.spreadTop;
          hoses.push({ m: pipeM(P(t.px, HEADER, r.cy), P(t.px, TOWER.foot + TOWER.length - 1, topY), Y(0.35)) });
        }
    }
    return { pipes, hoses };
  }, []);
  return (
    <group>
      <Instances items={pipes} geometry={unitCyl} color={COL.water} cast={false} />
      <Instances items={hoses} geometry={unitCyl} color={COL.hose} cast={false} />
    </group>
  );
}

/* ------------------------------------------------------------------ */
/* Picking, tags, dimensions                                          */
/* ------------------------------------------------------------------ */

const rowFoot = (r: RowSpec) => {
  const half = r.kind === "frame" ? FRAME.depth / 2 : CART.base / 2 + 4;
  const run = r.kind === "frame" ? [r.x0, r.x1] : [cartXs(r)[0] - 2, cartXs(r)[CART.perRow - 1] + CART.length + 2];
  return { x0: run[0], x1: run[1], y0: r.cy - half, y1: r.cy + half, h: r.kind === "frame" ? FRAME.height : TOWER.foot + TOWER.length + 4 };
};

function RowPicker() {
  const hover = useBarrie((s) => s.hover);
  const selected = useBarrie((s) => s.selected);
  return (
    <group>
      {ROWS.map((r) => {
        const f = rowFoot(r);
        const w = Math.abs(X(f.x1) - X(f.x0)), d = Math.abs(Z(f.y1) - Z(f.y0)), h = Y(f.h);
        const on = hover === r.id || selected === r.id;
        return (
          <group key={r.id} position={[(X(f.x0) + X(f.x1)) / 2, h / 2, (Z(f.y0) + Z(f.y1)) / 2]}>
            <mesh
              onPointerOver={(e: ThreeEvent<PointerEvent>) => {
                e.stopPropagation();
                useBarrie.getState().setHover(r.id);
                document.body.style.cursor = "pointer";
              }}
              onPointerOut={() => {
                if (useBarrie.getState().hover === r.id) useBarrie.getState().setHover(undefined);
                document.body.style.cursor = "";
              }}
              onClick={(e: ThreeEvent<MouseEvent>) => {
                e.stopPropagation();
                if (e.delta > 4) return;
                const b = useBarrie.getState();
                b.select(b.selected === r.id ? undefined : r.id);
              }}
            >
              <boxGeometry args={[w, h, d]} />
              <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
            </mesh>
            {on ? <SelectBox w={w} h={h} d={d} strong={selected === r.id} /> : null}
          </group>
        );
      })}
    </group>
  );
}

function SelectBox({ w, h, d, strong }: { w: number; h: number; d: number; strong: boolean }) {
  const geo = useMemo(() => new EdgesGeometry(new BoxGeometry(w + 0.06, h + 0.04, d + 0.06)), [w, h, d]);
  return (
    <group>
      <lineSegments geometry={geo}>
        <lineBasicMaterial color={C.select} transparent opacity={strong ? 1 : 0.75} />
      </lineSegments>
      {strong ? (
        <mesh position={[0, -h / 2 + 0.012, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[w + 0.06, d + 0.06]} />
          <meshBasicMaterial color={C.select} transparent opacity={0.12} depthWrite={false} />
        </mesh>
      ) : null}
    </group>
  );
}

/**
 * Labels mount once the scene has drawn: an <Html> created in the canvas's
 * first commit loses its root when the canvas wires its events up.
 */
function Labels() {
  const ready = useTwin((s) => s.sceneReady);
  const [go, setGo] = useState(false);
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => setGo(true), 50);
    return () => clearTimeout(t);
  }, [ready]);
  if (!go) return null;
  return (
    <>
      <RowTags />
      <Dimensions />
    </>
  );
}

/** Row ids at the aisle end of each row; the hovered or picked one says what's on it. */
function RowTags() {
  const hover = useBarrie((s) => s.hover);
  const selected = useBarrie((s) => s.selected);
  const rows = useRows();
  return (
    <group>
      {rows.map((st) => {
        const r = st.row;
        const px = r.side === "L" ? r.x1 + 14 : r.x0 - 14;
        const open = hover === r.id || selected === r.id;
        return (
          <Html key={r.id} position={[X(px), Y(6), Z(r.cy)]} center zIndexRange={[20, 10]} style={{ pointerEvents: "none" }}>
            <div
              className={cn(
                "flex items-center gap-1.5 rounded-full px-2 py-[3px] font-mono text-[10.5px] whitespace-nowrap shadow-[0_1px_3px_rgb(15_27_42/0.18)] ring-1 ring-inset transition-colors",
                open ? "bg-[#2563eb] text-white ring-[#2563eb]" : "bg-panel/90 text-ink ring-line-2 backdrop-blur",
              )}
            >
              {st.mark !== "ok" ? <span className={cn("size-1.5 rounded-full", st.mark === "warn" ? "bg-warn" : "bg-info")} /> : null}
              <span className="font-semibold">{r.id}</span>
              {open ? (
                <span className="font-sans">
                  {st.crop} · d{Math.floor(st.day)}/{st.cycle}
                </span>
              ) : null}
            </div>
          </Html>
        );
      })}
    </group>
  );
}

/** A dimension like SketchUp's: extension lines, the line itself with ticks, and the label in the middle. */
function Dim({ a, b, off, label, inferred, h = 0 }: { a: Vector3; b: Vector3; off: Vector3; label: string; inferred?: boolean; h?: number }) {
  const geo = useMemo(() => {
    const a2 = a.clone().add(off), b2 = b.clone().add(off);
    const dir = b2.clone().sub(a2).normalize();
    const tick = new Vector3().crossVectors(dir, off.lengthSq() > 0 ? off.clone().normalize() : up).normalize().multiplyScalar(0.07);
    const tickD = dir.clone().multiplyScalar(0.07);
    const pts = [a, a2.clone().add(off.clone().normalize().multiplyScalar(0.08)), b, b2.clone().add(off.clone().normalize().multiplyScalar(0.08)), a2, b2];
    for (const p of [a2, b2]) pts.push(p.clone().sub(tick).sub(tickD), p.clone().add(tick).add(tickD));
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(pts.flatMap((p) => [p.x, p.y, p.z]), 3));
    return g;
  }, [a, b, off]);
  const mid = a.clone().add(b).multiplyScalar(0.5).add(off);
  mid.y += h;
  const dark = useTwin((s) => s.theme) === "dark";
  return (
    <group>
      <lineSegments geometry={geo}>
        <lineBasicMaterial color={inferred ? "#c07a12" : dark ? "#c9d3de" : "#2b3440"} />
      </lineSegments>
      <Html position={mid} center zIndexRange={[18, 10]} style={{ pointerEvents: "none" }}>
        <span
          className={cn(
            "rounded-[3px] px-1 py-px font-mono text-[10.5px] whitespace-nowrap",
            inferred ? "bg-warn-soft text-luna-ink ring-1 ring-warn-line ring-inset" : "bg-panel/85 text-ink",
          )}
        >
          {label}
          {inferred ? " ·inf" : ""}
        </span>
      </Html>
    </group>
  );
}

function Dimensions() {
  const on = useBarrie((s) => s.dims);
  const dims = useMemo(() => {
    const W = ROOM.width, D = ROOM.depth;
    const L = RUNS[0], R = RUNS[1];
    const front = D + 28;
    const v = (x: number, a: number, b?: number) => (b === undefined ? new Vector3(x, 0, a) : new Vector3(x, a, b));
    const out: { a: Vector3; b: Vector3; off: Vector3; label: string; inferred?: boolean; h?: number }[] = [];
    // Chain across the near wall: aisle, frame, centre aisle, frame, aisle
    const chain = [0, L.x0, L.x0 + FRAME.length, R.x0, R.x0 + FRAME.length, W];
    for (let i = 0; i < chain.length - 1; i++)
      out.push({ a: P(chain[i], 0, D), b: P(chain[i + 1], 0, D), off: v(0, Z(front) - Z(D)), label: ftIn(chain[i + 1] - chain[i]) });
    out.push({ a: P(0, 0, D), b: P(W, 0, D), off: v(0, Z(front + 30) - Z(D)), label: `${ftIn(W)} inside` });
    // Room depth down the near (left) wall: inferred
    out.push({ a: P(0, 0, 0), b: P(0, 0, D), off: v(X(-40) - X(0), 0), label: `${ftIn(D)} inside`, inferred: true });
    // Frame depth and row pitch on the left run
    const f1 = L.firstTop;
    out.push({ a: P(0, 0, f1), b: P(0, 0, f1 + FRAME.depth), off: v(X(-14) - X(0), 0), label: ftIn(FRAME.depth) });
    out.push({ a: P(0, 0, 0), b: P(0, 0, f1), off: v(X(-14) - X(0), 0), label: ftIn(f1) });
    out.push({ a: P(0, 0, f1 + FRAME.depth), b: P(0, 0, f1 + FRAME.depth + ROW_PITCH - FRAME.depth / 2 + CART.base / 2), off: v(X(-14) - X(0), 0), label: ftIn(ROW_PITCH - FRAME.depth / 2 + CART.base / 2) });
    // One cart on R1
    const r1 = ROWS.find((r) => r.id === "R1")!;
    const c0 = cartXs(r1)[0];
    out.push({ a: P(c0, CART.deck + 1, r1.cy + FRAME.depth / 2), b: P(c0 + CART.length, CART.deck + 1, r1.cy + FRAME.depth / 2), off: v(0, 0, 0), label: ftIn(CART.length) });
    // Husky run and depth
    out.push({ a: P(HUSKY.x0, HUSKY.height, HUSKY.depth), b: P(HUSKY.x1, HUSKY.height, HUSKY.depth), off: v(0, Y(10), 0), label: ftIn(HUSKY.x1 - HUSKY.x0) });
    out.push({ a: P(HUSKY.x1, 0, 0), b: P(HUSKY.x1, 0, HUSKY.depth), off: v(X(HUSKY.x1 + 10) - X(HUSKY.x1), 0, 0), label: ftIn(HUSKY.depth) });
    // Tower hang, vertical, at the end of L1
    const l1 = ROWS.find((r) => r.id === "L1")!;
    const lx = cartXs(l1)[0] - 6;
    out.push({ a: P(lx, TOWER.foot, l1.cy - FRAME.depth / 2), b: P(lx, TOWER.foot + TOWER.length, l1.cy - FRAME.depth / 2), off: v(X(lx - 22) - X(lx), 0, 0), label: ftIn(TOWER.length) });
    // Column spacing
    out.push({ a: P(COLUMNS[0].px, 0, COLUMNS[0].py), b: P(COLUMNS[1].px, 0, COLUMNS[1].py), off: v(X(COLUMNS[0].px + 30) - X(COLUMNS[0].px), 0, 0), label: ftIn(COLUMNS[1].py - COLUMNS[0].py) });
    return out;
  }, []);
  if (!on) return null;
  return (
    <group>
      {dims.map((d, i) => (
        <Dim key={i} {...d} />
      ))}
    </group>
  );
}
