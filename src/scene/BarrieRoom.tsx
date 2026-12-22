import { Html } from "@react-three/drei";
import { type ThreeEvent, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { BoxGeometry, BufferGeometry, Color, type DirectionalLight, EdgesGeometry, Float32BufferAttribute, type InstancedMesh, type Material, Matrix4, MeshBasicMaterial, type OrthographicCamera, Quaternion, Vector3 } from "three";
import { cn } from "@/lib/format";
import { C, isDark } from "@/lib/theme";
import { useTwin } from "@/sim/store";
import { type Crop, climate, rowStates, type RowState } from "@/barrie/sim";
import { BENCH, CART, cartXs, COLUMN_SIZE, COLUMNS, FRAME, ftIn, HUSKY, IN, ROOM, ROW_PITCH, ROWS, RUNS, TABLE, TOWER, towerSlots, type RowSpec } from "@/barrie/spec";
import { useBarrie } from "@/barrie/store";
import { headGeometry } from "./barrie-crop";
import { GROW, haloMaterial, LED, ledMaterial, roomMaterial } from "./barrie-kit";
import { cartGeometry, CRATE, frameGeometry, LAMP_OFF, palette, roomGeometry, TOWER_TILT, TRAYS, trayGeometry } from "./barrie-parts";
import { GlowPads, type Pad } from "./glow";

/*
 * Barrie GY1 built from its drawings. Plan inches → world metres, turned 180°
 * so the doors' wall sits at the back of the default 3D view and the plan's
 * left side stays on the left.
 *
 * The room is about thirty draws: one merged mesh per surface, one instanced
 * mesh each for carts, frames and trays, and one per row for its crop.
 */
const X = (px: number) => (ROOM.width / 2 - px) * IN;
const Z = (py: number) => (ROOM.depth / 2 - py) * IN;
const Y = (inches: number) => inches * IN;
const P = (px: number, inches: number, py: number) => new Vector3(X(px), Y(inches), Z(py));
const up = new Vector3(0, 1, 0);

export function BarrieRoom() {
  return (
    <group>
      <Lamps />
      <Fabric />
      <Crops />
      <Spill />
      <RowPicker />
      <Labels />
    </group>
  );
}

/* ------------------------------------------------------------------ */
/* Light                                                               */
/* ------------------------------------------------------------------ */

function useLightsOn() {
  const [on, setOn] = useState(() => climate().lights);
  useEffect(() => {
    const t = setInterval(() => setOn(climate().lights), 5000);
    return () => clearInterval(t);
  }, []);
  return on;
}

/**
 * Switches the lamp light on every surface, and fits the sun's shadow map to
 * the room. The campus light covers 240 m; over these 18 m a map a quarter the
 * size is still five times sharper. Nothing that casts a shadow in here ever
 * moves, so the map is drawn as the room comes up and then left alone.
 */
function Lamps() {
  const on = useLightsOn();
  const scene = useThree((s) => s.scene);
  const gl = useThree((s) => s.gl);
  useLayoutEffect(() => {
    const dark = isDark();
    GROW.uGrow.value.set("#ffe2ee").multiplyScalar(on ? (dark ? 0.72 : 0.36) : 0);
    GROW.uShelf.value.set("#f1f6ff").multiplyScalar(on ? (dark ? 0.5 : 0.25) : 0);
    LED.uOn.value = on ? 1 : 0;
  }, [on]);

  const sun = useRef<DirectionalLight | undefined>(undefined);
  const settle = useRef(0);
  useLayoutEffect(() => {
    let l: DirectionalLight | undefined;
    scene.traverse((o) => {
      if ((o as DirectionalLight).isDirectionalLight && o.castShadow) l = o as DirectionalLight;
    });
    if (!l) return;
    const light = l, { shadow } = light, cam = shadow.camera;
    const was = { left: cam.left, right: cam.right, top: cam.top, bottom: cam.bottom, near: cam.near, far: cam.far, bias: shadow.bias, normalBias: shadow.normalBias };
    const size = shadow.mapSize.x;
    // A new size only takes effect on a new map.
    const resize = (n: number) => {
      shadow.mapSize.set(n, n);
      shadow.map?.dispose();
      shadow.map = null;
    };
    resize(1024);
    const dist = light.position.length();
    Object.assign(cam, { left: -12.5, right: 12.5, top: 11, bottom: -11, near: dist - 16, far: dist + 16 });
    cam.updateProjectionMatrix();
    Object.assign(shadow, { bias: -0.001, normalBias: 0.035, autoUpdate: false, needsUpdate: true });
    sun.current = light;
    settle.current = 0;
    // The map does not survive a lost graphics context.
    const again = () => void (settle.current = 0);
    gl.domElement.addEventListener("webglcontextrestored", again);
    return () => {
      gl.domElement.removeEventListener("webglcontextrestored", again);
      resize(size);
      const { bias, normalBias, ...box } = was;
      Object.assign(cam, box);
      cam.updateProjectionMatrix();
      Object.assign(shadow, { bias, normalBias, autoUpdate: true });
      sun.current = undefined;
    };
  }, [scene, gl]);
  useFrame(() => {
    if (sun.current && settle.current < 6) {
      settle.current++;
      sun.current.shadow.needsUpdate = true;
    }
  });
  return null;
}

/** Soft contact shade under everything that stands on the floor, and the pools the lamp lines throw on it. */
function Spill() {
  const on = useLightsOn();
  const { shade, light } = useMemo(() => {
    const pad = (x0: number, x1: number, y0: number, y1: number, spread: number, k?: number, color?: string): Pad => ({ x: X((x0 + x1) / 2), z: Z((y0 + y1) / 2), y: 0.013, w: Y(x1 - x0), d: Y(y1 - y0), spread, k, color });
    const shade: Pad[] = ROWS.flatMap((r) => cartXs(r).map((x) => pad(x, x + CART.length, r.cy - CART.base / 2, r.cy + CART.base / 2, 0.22)));
    shade.push(pad(TABLE.x0, TABLE.x1, TABLE.y0, TABLE.y1, 0.35), pad(HUSKY.x0, HUSKY.x1, 0, HUSKY.depth, 0.35), pad(BENCH.x0, BENCH.x1, BENCH.y0, BENCH.y1, 0.35));
    const h = COLUMN_SIZE / 2;
    for (const c of COLUMNS) shade.push(pad(c.px - h, c.px + h, c.py - h, c.py + h, 0.4));
    const light = ROWS.filter((r) => r.kind === "frame").flatMap((r) => [-1, 1].map((s) => pad(r.x0, r.x1, r.cy + s * LAMP_OFF - 1, r.cy + s * LAMP_OFF + 1, 0.55, 0.55, "#ffb9d6")));
    return { shade, light };
  }, []);
  return (
    <>
      <GlowPads pads={shade} mode="shade" strength={0.8} />
      {on ? <GlowPads pads={light} strength={0.55} /> : null}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Everything that is not alive                                        */
/* ------------------------------------------------------------------ */

const none = () => null;

/** Copies of one geometry. The matrices are laid down once; swapping `geometry` keeps them. */
function Copies({ at, colors, geometry, material, cast = false, receive = true }: { at: Matrix4[]; colors?: Color[]; geometry: BufferGeometry; material: Material; cast?: boolean; receive?: boolean }) {
  const ref = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    at.forEach((x, i) => m.setMatrixAt(i, x));
    colors?.forEach((c, i) => m.setColorAt(i, c));
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.computeBoundingSphere();
  }, [at, colors, geometry]);
  return <instancedMesh key={at.length} ref={ref} args={[undefined, undefined, at.length]} geometry={geometry} material={material} castShadow={cast} receiveShadow={receive} raycast={none} />;
}

const move = (px: number, h: number, py: number) => new Matrix4().makeTranslation(X(px), Y(h), Z(py));

/** Floor, walls, doors, columns, benches, shelving, pipework, frames and carts. */
function Fabric() {
  const on = useLightsOn();
  const dark = isDark();
  const g = useMemo(() => {
    const p = palette();
    return { room: roomGeometry(p), cart: cartGeometry(p), frame: frameGeometry(p), tray: trayGeometry() };
  }, []);
  const m = useMemo(
    () => ({
      kit: roomMaterial(),
      floor: roomMaterial({ finish: "epoxy" }),
      walls: roomMaterial({ finish: "panel" }),
      concrete: roomMaterial({ finish: "concrete" }),
      card: roomMaterial({ finish: "cardboard" }),
      leaf: roomMaterial({ leaf: true }),
      led: ledMaterial(),
      halo: haloMaterial(),
      tube: new MeshBasicMaterial({ toneMapped: false }),
    }),
    [],
  );
  useLayoutEffect(() => {
    m.tube.color.set(on ? "#ffffff" : dark ? "#6d7176" : "#c4c8cc");
  }, [m, on, dark]);
  const at = useMemo(
    () => ({
      // Two batches, so the run you are not looking at is skipped close up.
      runs: (["L", "R"] as const).map((side) => ({
        carts: ROWS.filter((r) => r.side === side).flatMap((r) => cartXs(r).map((x) => move(x + CART.length / 2, 0, r.cy))),
        frames: ROWS.filter((r) => r.side === side && r.kind === "frame").map((r) => move((r.x0 + r.x1) / 2, 0, r.cy)),
      })),
      trays: TRAYS.map(([x, h, y], i) => move(x, h, y).multiply(new Matrix4().makeRotationY(i % 2 ? Math.PI : 0))),
    }),
    [],
  );
  return (
    <group>
      <mesh geometry={g.room.concrete} material={m.concrete} raycast={none} />
      <mesh geometry={g.room.floor} material={m.floor} receiveShadow raycast={none} />
      <mesh geometry={g.room.walls} material={m.walls} receiveShadow raycast={none} />
      <mesh geometry={g.room.kit} material={m.kit} castShadow receiveShadow raycast={none} />
      <mesh geometry={g.room.card} material={m.card} castShadow receiveShadow raycast={none} />
      <mesh geometry={g.room.tubes} material={m.tube} raycast={none} />
      {at.runs.map((run, i) => (
        <group key={i}>
          <Copies at={run.carts} geometry={g.cart} material={m.kit} cast />
          <Copies at={run.frames} geometry={g.frame.body} material={m.kit} cast />
          <Copies at={run.frames} geometry={g.frame.led} material={m.led} receive={false} />
          {on && dark ? <Copies at={run.frames} geometry={g.frame.halo} material={m.halo} receive={false} /> : null}
        </group>
      ))}
      <Copies at={at.trays} geometry={g.tray} material={m.leaf} />
    </group>
  );
}

/* ------------------------------------------------------------------ */
/* Crop                                                                */
/* ------------------------------------------------------------------ */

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

/** 0 the whole room, 1 a few rows, 2 close enough to count leaves. Steps with a little slack so it never flickers. */
const STEPS = [82, 185];
/** Metres either side of the middle of the view in which rows get the closest level. */
const NEAR = 3.2;
const look = new Vector3();
function useDetail() {
  const camera = useThree((s) => s.camera) as OrthographicCamera;
  const [level, setLevel] = useState(0);
  // Which rows are near, one bit each.
  const [near, setNear] = useState(0);
  useFrame(() => {
    let l = level;
    while (l < 2 && camera.zoom > STEPS[l] * 1.05) l++;
    while (l > 0 && camera.zoom < STEPS[l - 1] * 0.95) l--;
    if (l !== level) setLevel(l);
    if (l < 2) return;
    // Where the middle of the view meets the crop, at tower mid-height.
    camera.getWorldDirection(look);
    const z = camera.position.z + (look.z * (1.6 - camera.position.y)) / Math.min(-0.05, look.y);
    let bits = 0;
    for (let i = 0; i < ROWS.length; i++) if (Math.abs(Z(ROWS[i].cy) - z) < NEAR + (near & (1 << i) ? 0.3 : 0)) bits |= 1 << i;
    if (bits !== near) setNear(bits);
  });
  return (i: number) => (level < 2 || near & (1 << i) ? level : 1);
}

function Crops() {
  const rows = useRows();
  const detail = useDetail();
  const material = useMemo(() => roomMaterial({ leaf: true }), []);
  return (
    <group>
      {rows.map((st, i) => (
        <RowCrop key={st.row.id} st={st} level={detail(i)} material={material} />
      ))}
    </group>
  );
}

const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
/** Heads are drawn a little fuller than they measure flat, as lettuce stands. */
const FULL: Record<Crop, number> = { Butterhead: 1.18, "Green oakleaf": 1.2, "Red oakleaf": 1.2, Romaine: 1.16, "Genovese basil": 1.24, "Lacinato kale": 1.18, Arugula: 1.2 };

/** One row's plants, one instance per site: each head grows out of its slot and leans up to the light. */
function RowCrop({ st, level, material }: { st: RowState; level: number; material: Material }) {
  const { at, colors } = useMemo(() => {
    const at: Matrix4[] = [], colors: Color[] = [];
    const { row: r, crop, growth, towersPlanted } = st;
    const face = new Quaternion(), spin = new Quaternion(), axis = new Vector3(), scale = new Vector3();
    const total = CART.perRow * CART.towers;
    const size = (id: number) => 1.4 + 5.2 * Math.pow(growth, 0.72) * (0.86 + 0.28 * hash(id)) * FULL[crop];
    const add = (p: Vector3, id: number, rIn: number) => {
      const s = Y(rIn);
      scale.set(s * (hash(id + 3) > 0.5 ? 1 : -1), s, s * 0.96);
      at.push(new Matrix4().compose(p, face, scale));
      // Neighbours differ a touch in tone and warmth.
      const v = 0.86 + 0.26 * hash(id + 11), w = (hash(id + 19) - 0.5) * 0.1;
      colors.push(new Color(v * (1 + w), v, v * (1 - w)));
    };
    let n = 0;
    for (const cx of cartXs(r))
      for (const t of towerSlots(cx)) {
        const i = n++;
        if (i < total - towersPlanted) continue;
        const foot = P(t.px, TOWER.foot, r.cy + t.face * TOWER.spreadFoot);
        const top = P(t.px, TOWER.foot + TOWER.length, r.cy + t.face * TOWER.spreadTop);
        const along = top.clone().sub(foot).normalize();
        // The open slot faces out, away from the cart's centreline.
        const out = -t.face;
        for (let k = 0; k < TOWER.sites; k++) {
          const id = i * TOWER.sites + k + r.index * 997 + (r.side === "L" ? 0 : 5003);
          const p = foot.clone().addScaledVector(along, Y(TOWER.plantStart + (TOWER.plantZone / (TOWER.sites - 1)) * k));
          p.z += out * Y(TOWER.size / 2 - 0.5);
          face.setFromAxisAngle(up, (out > 0 ? 0 : Math.PI) + (hash(id + 5) - 0.5) * 0.5);
          spin.setFromAxisAngle(axis.set(0, 0, 1), (hash(id + 7) - 0.5) * 0.7);
          face.multiply(spin);
          spin.setFromAxisAngle(axis.set(1, 0, 0), out * -TOWER_TILT);
          face.premultiply(spin);
          add(p, id, size(id));
        }
      }
    // Harvest under way: some of what has been cut lies in the crate on the work table.
    if (towersPlanted < total)
      CRATE.forEach(([px, h, py], i) => {
        face.setFromAxisAngle(axis.set(1, 0, 0), -Math.PI / 2 + 0.35);
        spin.setFromAxisAngle(axis.set(0, 1, 0), i * 2.4);
        face.premultiply(spin);
        add(P(px, h, py), i, size(i) * 0.92);
      });
    return { at, colors };
  }, [st]);
  // A seedling is a few pixels even close up.
  return <Copies at={at} colors={colors} geometry={headGeometry(st.crop, st.growth < 0.22 ? Math.min(level, 1) : level)} material={material} />;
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
            {/* Never drawn, still hit: the ray test ignores visibility. */}
            <mesh
              visible={false}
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
