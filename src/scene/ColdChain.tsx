import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import { BoxGeometry, type BufferGeometry, Color, DoubleSide, type Group, type InstancedMesh, Object3D, PlaneGeometry } from "three";
import { isDark, shade } from "@/lib/theme";
import { COLD_ROOMS } from "@/sim/layout";
import { twin, useTwin } from "@/sim/store";
import { GlowPads, type Pad } from "./glow";
import { Kit, softSpot } from "./cold-kit";
import { Pickable, StatusLight } from "./primitives";
import { surf } from "./surfaces";
import { Trucks } from "./Trucks";
import { useBuilt } from "./use-built";

/** Room height, insulated panel thickness, and the kerb the cut-away walls keep. */
const H = 4.6;
const T = 0.16;
const KERB = 0.42;
const DOOR_W = 3;
const DOOR_H = 3.2;
/** Rack levels (m) and depth into the room; the floor row stands nearer the door. */
const LEVELS = [0.17, 1.55, 2.93];
const RACK_Z = 15.6;
const FLOOR_Z = 7.2;
/** Pallet centres across the room, from its middle: two bays each side of the aisle. */
const ACROSS = [-6.95, -5.37, -3.73, -2.15, 2.15, 3.73, 5.37, 6.95];
const FANS = [-5.6, -4.4, 4.4, 5.6];

const DOCKS = [43, 49, 55];
const DOCK_Z = 32;
const PANEL_H = 0.6;
const DOOR_PANELS = 5;

const WHITE = "#f4f8fb";
const PALE = "#dfe6ec";
const MID = "#8d99a6";
const DARK = "#262d35";
const POST = "#5d7188";
const BEAM = "#a9774a";
const WARN = "#c9a94a";

type Room = (typeof COLD_ROOMS)[number];
interface Load {
  x: number;
  y: number;
  z: number;
  kind: 0 | 1;
  s: number;
}

const o = new Object3D();
const col = new Color();
const noRay = () => {};
/** A steady 0..1 per index: same stock on every load. */
const hash = (i: number) => Math.abs(Math.sin(i * 78.233 + 3.1) * 43758.5453) % 1;

/** Cold rooms, dispatch docks and the reefer trucks. */
export function ColdChain() {
  return (
    <group userData={{ dynamic: true }}>
      <Building />
      {COLD_ROOMS.map((r) => (
        <ColdRoom key={r.id} room={r} />
      ))}
      <Fans />
      <Stock />
      {DOCKS.map((x, i) => (
        <Pickable key={x} id={`DOCK-${i + 1}`} position={[x, 0, DOCK_Z]}>
          <mesh position={[0, 1.95, 0.2]} visible={false}>
            <boxGeometry args={[3.7, 3.9, 0.9]} />
          </mesh>
        </Pickable>
      ))}
      <DockDoors />
      <Trucks />
    </group>
  );
}

/* Pallets ------------------------------------------------------------ */

function woodPallet(k: Kit) {
  for (let i = 0; i < 6; i++) k.box([1.2, 0.022, 0.13], [0, 0.133, -0.435 + i * 0.174], i % 2 ? "#b58a58" : "#c39a66");
  for (const z of [-0.45, 0, 0.45]) {
    for (const x of [-0.52, 0, 0.52]) k.box([0.14, 0.08, 0.1], [x, 0.075, z], "#8f6c44");
    k.box([1.2, 0.02, 0.1], [0, 0.025, z], "#a67d4e");
    k.box([1.2, 0.02, 0.1], [0, 0.118, z], "#a67d4e");
  }
}

/** Taped cartons, four courses, each with a printed label. */
function cartonPallet() {
  const k = new Kit();
  woodPallet(k);
  const h = 0.25;
  for (let l = 0; l < 4; l++)
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 2; j++) {
        const x = (i - 1) * 0.386, z = (j - 0.5) * 0.475, y = 0.146 + h / 2 + l * (h + 0.006);
        const f = j ? 1 : -1;
        k.box([0.378, h, 0.466], [x, y, z], ["#c49c6d", "#b88f60", "#c8a274"][(i + j * 2 + l) % 3]);
        // Tape over the top and down the end, then the label with its bar code.
        const ze = z + 0.235 * f, end = j ? "z" : "-z";
        if (l === 3) k.mark(0.05, 0.466, [x, y + h / 2 + 0.002, z], "y", "#dfcaa5");
        k.mark(0.05, 0.07, [x, y + h / 2 - 0.035, ze], end, "#dfcaa5");
        k.mark(0.14, 0.09, [x + 0.08, y - 0.035, ze], end, "#f5f7f8");
        k.mark(0.1, 0.03, [x + 0.08, y - 0.05, ze + 0.002 * f], end, "#30363d");
        if (i !== 1) k.mark(0.14, 0.09, [x + 0.191 * (i - 1), y - 0.02, z + 0.08], i ? "x" : "-x", "#f5f7f8");
      }
  return k.build();
}

/** Returnable crates with the crop showing: vented sides, stacking rims, an open top course. */
function cratePallet() {
  const k = new Kit();
  woodPallet(k);
  const h = 0.235;
  for (let l = 0; l < 4; l++)
    for (const x of [-0.295, 0.295])
      for (const z of [-0.242, 0.242]) {
        const y = 0.146 + l * (h + 0.008);
        const c = "#56636f";
        const f = Math.sign(z), g = Math.sign(x);
        k.box([0.56, h - 0.03, 0.455], [x, y + h / 2 - 0.02, z], c);
        // Stacking rim; the top course is left open round its lettuces.
        if (l < 3) k.box([0.585, 0.035, 0.48], [x, y + h - 0.017, z], "#76838f");
        else
          for (const s of [-1, 1]) {
            k.box([0.585, 0.035, 0.022], [x, y + h - 0.017, z + 0.229 * s], "#76838f");
            k.box([0.022, 0.035, 0.44], [x + 0.281 * s, y + h - 0.017, z], "#76838f");
          }
        // Vents, with the crop showing through.
        for (const v of [0.07, 0.125]) {
          k.mark(0.4, 0.026, [x, y + v, z + 0.23 * f], f > 0 ? "z" : "-z", "#6fa548");
          k.mark(0.3, 0.026, [x + 0.283 * g, y + v, z], g > 0 ? "x" : "-x", "#6fa548");
        }
        if (l === 3) k.greens(0.52, 0.42, 3, 2, [x, y + h - 0.02, z], 0.105, 1 + x + z * 2);
      }
  return k.build();
}

/** Where every pallet stands: rack slots and floor lanes in the cold rooms (as many as the room reports), and the staging bays. */
function loadsOf(counts: number[]): Load[] {
  const out: Load[] = [];
  COLD_ROOMS.forEach(({ bounds: [x0, z0, x1] }, r) => {
    const cx = (x0 + x1) / 2;
    const n = Math.min(32, counts[r]);
    const slots = Array.from({ length: 32 }, (_, i) => i);
    // Floor lanes and the lower levels fill first, with a few gaps left as in a working store.
    const order = slots.sort((a, b) => rank(a, r) - rank(b, r)).slice(0, n);
    for (const i of order) {
      const c = i % 8, l = Math.floor(i / 8);
      const j = hash(i + r * 40);
      out.push({ x: cx + ACROSS[c], y: l ? LEVELS[l - 1] + 0.01 : 0.07, z: z0 + (l ? RACK_Z : FLOOR_Z) + (j - 0.5) * 0.06, kind: (Math.floor(c / 2) + l + r) % 2 ? 1 : 0, s: 0.94 + j * 0.16 });
    }
  });
  // Staging pallets in dispatch.
  for (let i = 0; i < 8; i++) out.push({ x: 41 + (i % 4) * 2.2, y: 0.055, z: 22 + Math.floor(i / 4) * 2.4, kind: i % 3 === 1 ? 1 : 0, s: 0.96 + hash(i + 90) * 0.14 });
  return out;
}
const rank = (i: number, r: number) => [0.55, 0.25, 0.5, 0.75][Math.floor(i / 8)] + hash(i * 3 + r * 57) * 0.62;

function Stock() {
  const dark = isDark();
  const n1 = useTwin((s) => Number(s.sim.assets["CR-1"]?.detail?.pallets ?? 22));
  const n2 = useTwin((s) => Number(s.sim.assets["CR-2"]?.detail?.pallets ?? 18));
  const geo = useBuilt(() => [cartonPallet(), cratePallet()], []);
  const film = useBuilt(() => new BoxGeometry(1.2, 0.96, 0.99).translate(0, 0.65, 0), []);
  const loads = useMemo(() => loadsOf([n1 || 0, n2 || 0]), [n1, n2]);
  const kinds = useMemo(() => [loads.filter((l) => l.kind === 0), loads.filter((l) => l.kind === 1)], [loads]);
  const refs = useRef<(InstancedMesh | null)[]>([]);
  const wrap = useRef<InstancedMesh>(null);
  const caster = useRef<InstancedMesh>(null);
  const block = useBuilt(() => new BoxGeometry(1.18, 1.12, 0.96).translate(0, 0.57, 0), []);
  useLayoutEffect(() => {
    const place = (m: InstancedMesh | null, list: Load[]) => {
      if (!m) return;
      list.forEach((l, i) => {
        o.position.set(l.x, l.y, l.z);
        o.rotation.set(0, (hash(i + 7) - 0.5) * 0.05, 0);
        o.scale.set(1.24, l.s, 1.24);
        o.updateMatrix();
        m.setMatrixAt(i, o.matrix);
        m.setColorAt(i, col.setScalar(0.88 + hash(i + 31) * 0.2));
      });
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.computeBoundingSphere();
    };
    place(refs.current[0], kinds[0]);
    place(refs.current[1], kinds[1]);
    place(wrap.current, kinds[0]);
    place(caster.current, loads);
  }, [kinds, loads]);
  return (
    <>
      {kinds.map((list, k) => (
        <instancedMesh key={`${k}-${list.length}`} ref={(m) => void (refs.current[k] = m)} args={[geo[k], undefined, list.length]} receiveShadow raycast={noRay}>
          {/* A trace of the rooms' cool light, so the stock never sinks into the dark. */}
          <meshStandardMaterial {...surf(k ? "plastic" : "cardboard")} vertexColors emissive="#9fc4e8" emissiveIntensity={dark ? 0.035 : 0} />
        </instancedMesh>
      ))}
      {/* Plain blocks cast the shadows for all this detail; they never show themselves. */}
      <instancedMesh key={`c${loads.length}`} ref={caster} args={[block, undefined, loads.length]} castShadow raycast={noRay}>
        <meshBasicMaterial colorWrite={false} depthWrite={false} />
      </instancedMesh>
      <instancedMesh key={`w${kinds[0].length}`} ref={wrap} args={[film, undefined, kinds[0].length]} raycast={noRay}>
        <meshStandardMaterial {...surf("film")} color="#dfeaf2" transparent opacity={0.14} depthWrite={false} />
      </instancedMesh>
    </>
  );
}

/* Fixed building parts, all rooms and docks in a few draws ------------ */

/** A wall face looking into the room, lit from above. Seen from outside it is culled: the near walls open up from any angle. */
function wallFace(k: Kit, w: number, x: number, z: number, ry: number) {
  const g = new PlaneGeometry(w, H, 1, 6);
  k.add(g, WHITE, [x, H / 2, z], [0, ry, 0], (y) => 0.62 + 0.5 * (y / H) ** 1.5);
}

function roomFrame(k: Kit, { bounds: [x0, z0, x1, z1] }: Room) {
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0;
  // Panel thickness shows as a kerb at the cut and a rim round the top, joined by corner posts.
  const wing = (w - DOOR_W - 0.5) / 2;
  for (const [y, h] of [[KERB / 2, KERB], [H - 0.09, 0.18]] as const) {
    k.round([w, h, T], [cx, y, z1 - T / 2], WHITE, 0.03);
    for (const x of [x0 + T / 2, x1 - T / 2]) k.round([T, h, d], [x, y, cz], WHITE, 0.03);
    if (y > 1) k.round([w, h, T], [cx, y, z0 + T / 2], WHITE, 0.03);
    else for (const s of [-1, 1]) k.round([wing, h, T], [cx + s * (w / 2 - wing / 2), y, z0 + T / 2], WHITE, 0.03);
  }
  for (const x of [x0 + T / 2, x1 - T / 2]) for (const z of [z0 + T / 2, z1 - T / 2]) k.round([T, H, T], [x, H / 2, z], WHITE, 0.03);
  // Coving where the wall meets the floor, and a bumper rail along the back.
  k.box([w - 0.4, 0.13, 0.13], [cx, 0.09, z1 - T - 0.02], PALE, [Math.PI / 4, 0, 0]);
  for (const s of [-1, 1]) k.box([0.13, 0.13, d - 0.4], [cx + s * (w / 2 - T - 0.02), 0.09, cz], PALE, [0, 0, Math.PI / 4]);

  // Door frame: insulated jambs and header, sealing gasket, sill, control box, and a sliver of panel above.
  const jh = DOOR_H + 0.06;
  for (const s of [-1, 1]) {
    k.round([0.26, jh + 0.24, 0.3], [cx + s * (DOOR_W / 2 + 0.14), (jh + 0.24) / 2, z0 + 0.05], PALE, 0.04);
    k.box([0.05, jh, 0.06], [cx + s * (DOOR_W / 2 + 0.02), jh / 2, z0 - 0.06], DARK);
    k.round([0.14, 0.9, 0.14], [cx + s * (DOOR_W / 2 + 0.42), 0.45, z0 - 0.35], WARN, 0.05);
    k.box([0.15, 0.12, 0.15], [cx + s * (DOOR_W / 2 + 0.42), 0.62, z0 - 0.35], DARK);
  }
  k.round([DOOR_W + 0.54, 0.26, 0.3], [cx, jh + 0.12, z0 + 0.05], PALE, 0.04);
  k.box([DOOR_W, 0.05, 0.06], [cx, jh - 0.03, z0 - 0.06], DARK);
  k.box([DOOR_W, 0.03, 0.34], [cx, 0.06, z0 + 0.05], MID);
  k.round([0.3, 0.42, 0.1], [cx - DOOR_W / 2 - 0.16, 1.5, z0 - 0.14], DARK, 0.03);

  // Pallet racking on both sides of the aisle: braced uprights, beams, slot decks.
  for (const s of [-1, 1]) {
    const mid = cx + s * 4.55;
    for (const u of [-3.24, 0, 3.24]) {
      for (const z of [-0.56, 0.56]) {
        k.box([0.09, 4.05, 0.08], [mid + u, 2.08, z0 + RACK_Z + z], POST);
        k.box([0.16, 0.02, 0.14], [mid + u, 0.07, z0 + RACK_Z + z], MID);
      }
      for (let i = 0; i < 4; i++) k.box([0.03, 0.03, 1.42], [mid + u, 0.6 + i * 0.95, z0 + RACK_Z], POST, [i % 2 ? 0.75 : -0.75, 0, 0]);
    }
    for (const y of LEVELS)
      for (const u of [-1.62, 1.62]) for (const z of [-0.56, 0.56]) k.box([3.15, 0.11, 0.05], [mid + u, y - 0.06, z0 + RACK_Z + z], BEAM);
    // Rack end guard.
    k.round([0.12, 0.4, 1.15], [cx + s * 1.18, 0.25, z0 + RACK_Z], WARN, 0.04);
  }

  // Ceiling rails, a pair of slim luminaires, and the evaporators hung off the back rail with their pipework.
  for (const f of [0.34, 0.66]) {
    const z = z0 + d * f;
    k.box([w - 0.3, 0.09, 0.09], [cx, H - 0.08, z], PALE);
    k.box([w - 2.2, 0.05, 0.16], [cx, H - 0.17, z], MID);
  }
  for (const s of [-1, 1]) {
    const ex = cx + s * 5, ez = z1 - 0.95;
    k.round([2.7, 0.72, 0.72], [ex, H - 0.56, ez], WHITE, 0.05);
    k.box([2.6, 0.05, 0.86], [ex, H - 0.95, ez], MID);
    // Frosted coil on the back and underside lip.
    k.box([2.5, 0.5, 0.05], [ex, H - 0.56, ez + 0.37], "#ffffff");
    for (let i = 0; i < 12; i++) k.box([0.02, 0.5, 0.06], [ex - 1.18 + i * 0.215, H - 0.56, ez + 0.38], "#c4d6e4");
    for (const v of [-0.6, 0.6]) {
      k.cyl(0.31, 0.05, [ex + v, H - 0.56, ez - 0.365], PALE, "z", 24);
      k.cyl(0.275, 0.02, [ex + v, H - 0.56, ez - 0.385], "#141a20", "z", 24);
    }
    for (const v of [-1.1, 1.1]) k.box([0.04, 0.24, 0.04], [ex + v, H - 0.12, ez], MID);
    // Suction line to the wall and the drain.
    k.cyl(0.05, 0.7, [ex + s * 1.65, H - 0.4, ez], "#c4d6e4", "x", 10);
    k.cyl(0.03, H - 1, [ex + s * 1.42, (H - 1) / 2 + 0.05, ez + 0.6], MID, "y", 8);
  }
}

/** Dock portals with shelters, door tracks, levellers and bay lamps. `matt` takes the rubber and the leveller deck, which would mirror the sun as paint. */
function dockFrame(k: Kit, matt: Kit) {
  // Panel wall behind the frame.
  for (const s of [-1, 1]) {
    k.round([0.42, 3.75, 0.2], [s * 1.59, 1.9, 0], PALE, 0.03);
    // Bumpers, shelter pads and bollards on the yard side.
    matt.round([0.24, 0.5, 0.16], [s * 1.5, 0.86, 0.72], "#14181c", 0.03);
    matt.round([0.34, 3.3, 0.62], [s * 1.52, 2.08, 0.42], "#1c2228", 0.06);
    k.box([0.05, 3.3, 0.02], [s * 1.44, 2.08, 0.74], "#d5dbe1");
    k.round([0.16, 0.95, 0.16], [s * 2.05, 0.5, 0.95], WARN, 0.05);
    k.box([0.17, 0.12, 0.17], [s * 2.05, 0.7, 0.95], DARK);
    // Door tracks: up the jamb, then back into the hall on a braced arm.
    k.box([0.05, 3.15, 0.07], [s * 1.35, 1.62, -0.14], MID);
    k.box([0.05, 0.06, 2.5], [s * 1.35, 3.36, -1.36], MID);
    k.box([0.05, 0.05, 1.5], [s * 1.45, 2.88, -0.68], MID, [0.7, 0, 0]);
  }
  k.round([3.6, 0.5, 0.2], [0, 3.62, 0], PALE, 0.03);
  matt.round([3.38, 0.36, 0.62], [0, 3.62, 0.42], "#1c2228", 0.06);
  k.cyl(0.045, 2.7, [0, 3.45, -0.16], MID, "x", 10);
  k.box([2.7, 0.05, 0.05], [0, 3.36, -2.6], MID);
  // Leveller ramp from the hall floor to the truck bed: steel deck, side skirts, marked edges, hinged lip.
  const run = 2.75, rise = 1, a = Math.atan2(rise, run), L = Math.hypot(run, rise), zc = 0.82, yc = 0.07 + rise / 2;
  matt.box([2.1, 0.05, L], [0, yc, zc], "#39424c", [-a, 0, 0]);
  for (let i = 0; i < 9; i++) matt.box([1.7, 0.012, 0.03], [0, yc + 0.028 + (i - 4) * 0.3 * Math.sin(a), zc + (i - 4) * 0.3 * Math.cos(a)], "#59636f", [-a, 0, 0]);
  for (const s of [-1, 1]) {
    matt.box([0.1, 0.02, L], [s * 0.99, yc + 0.03, zc], WARN, [-a, 0, 0]);
    matt.profile([[-0.5, 0.07], [2.18, 0.07], [2.18, 1.02]], 0.05, "#3a434e", 0, s * 1.02);
  }
  // Bay lamp on a jointed arm, looking into the truck, and the door's control box. Neutral: the dock has no stop/go state.
  k.box([0.05, 0.05, 0.6], [1.62, 2.55, -0.38], MID, [0, 0.35, 0]);
  k.round([0.16, 0.16, 0.2], [1.5, 2.55, -0.72], DARK, 0.04);
  k.round([0.24, 0.36, 0.1], [-1.62, 1.45, -0.14], DARK, 0.03);
}

/** Dispatch floor kit: parked reach truck, pallet jack, stretch wrapper, spare pallets, bay markings. */
function dispatchKit(k: Kit) {
  // Reach truck.
  k.at([53.6, 0.05, 23.2], 0.5, () => {
    k.round([1.05, 0.95, 1.15], [0, 0.72, 0.55], "#e3e8ed", 0.12, undefined, 2);
    k.round([1.07, 0.16, 1.17], [0, 0.2, 0.55], DARK, 0.05);
    k.round([1, 0.1, 0.5], [0, 1.25, 0.75], DARK, 0.04);
    k.round([0.5, 0.45, 0.14], [-0.12, 1.45, 0.98], DARK, 0.06);
    k.round([0.5, 0.12, 0.46], [-0.12, 1.2, 0.7], "#38414b", 0.05);
    // Overhead guard.
    for (const x of [-0.47, 0.47]) for (const z of [0.08, 1.05]) k.box([0.06, 1.25, 0.06], [x, 1.72, z], DARK);
    for (let i = 0; i < 6; i++) k.box([1, 0.035, 0.04], [0, 2.34, 0.08 + i * 0.194], DARK);
    for (const x of [-0.47, 0.47]) k.box([0.06, 0.05, 1.03], [x, 2.34, 0.565], DARK);
    // Mast, carriage, forks, straddle legs.
    for (const x of [-0.34, 0.34]) {
      k.box([0.1, 2.7, 0.14], [x, 1.42, -0.12], "#59636f");
      k.box([0.07, 2.5, 0.1], [x * 0.78, 1.36, -0.18], MID);
      k.round([0.14, 0.16, 1.15], [x * 1.45, 0.16, -0.55], DARK, 0.03);
      k.cyl(0.11, 0.12, [x * 1.45, 0.12, -1.02], "#14181c", "x", 14);
      k.box([0.11, 0.035, 1.1], [x * 0.7, 0.24, -0.82], MID);
      k.box([0.11, 0.5, 0.04], [x * 0.7, 0.48, -0.26], MID);
    }
    for (const y of [0.35, 0.65]) k.box([0.78, 0.08, 0.05], [0, y, -0.23], DARK);
    for (const y of [1.4, 2.72]) k.box([0.72, 0.09, 0.08], [0, y, -0.12], "#59636f");
    k.cyl(0.035, 2, [0, 1.3, -0.14], "#cfd6dd", "y", 10);
    k.cyl(0.16, 0.16, [0, 0.16, 0.98], "#14181c", "x", 16);
    k.box([0.06, 0.3, 0.06], [0.28, 1.36, 0.22], DARK, [0.4, 0, 0]);
    k.cyl(0.14, 0.03, [0.28, 1.5, 0.27], DARK, "y", 14);
  });
  // Hand pallet jack.
  k.at([50.6, 0.05, 25.6], -0.35, () => {
    for (const x of [-0.19, 0.19]) {
      k.round([0.16, 0.06, 1.15], [x, 0.13, -0.4], "#5b6b7e", 0.02);
      k.cyl(0.04, 0.1, [x, 0.05, -0.82], DARK, "x", 10);
    }
    k.round([0.55, 0.26, 0.2], [0, 0.22, 0.24], "#5b6b7e", 0.04);
    k.cyl(0.05, 0.34, [0, 0.42, 0.32], MID, "y", 10);
    k.cyl(0.09, 0.16, [0, 0.1, 0.36], DARK, "x", 14);
    k.box([0.04, 0.95, 0.04], [0, 0.95, 0.5], DARK, [0.3, 0, 0]);
    k.cyl(0.02, 0.36, [0, 1.4, 0.64], DARK, "x", 8);
  });
  // Stretch wrapper: turntable, ramp, mast and film roll.
  k.at([54.6, 0.05, 15], 0, () => {
    k.cyl(0.95, 0.09, [0, 0.07, 0], "#77838f", "y", 32);
    k.cyl(0.99, 0.05, [0, 0.03, 0], DARK, "y", 32);
    k.round([0.7, 0.14, 1.2], [1.35, 0.08, 0], "#cfd6dd", 0.03);
    k.round([0.34, 2.5, 0.34], [1.45, 1.35, 0], "#e3e8ed", 0.05);
    k.round([0.2, 0.7, 0.3], [1.18, 0.85, 0], DARK, 0.04);
    k.cyl(0.11, 0.55, [1.14, 0.85, -0.3], "#eef4f8", "y", 16);
    k.round([0.06, 0.34, 0.42], [1.24, 1.75, -0.1], DARK, 0.02);
  });
  // Spare pallets.
  for (let i = 0; i < 7; i++) k.at([56.4, 0.05 + i * 0.147, 19.6], (hash(i) - 0.5) * 0.08, () => woodPallet(k));
  for (let i = 0; i < 4; i++) k.at([56.4, 0.05 + i * 0.147, 18.2], (hash(i + 9) - 0.5) * 0.08, () => woodPallet(k));
  // Bay markings round the eight staging places.
  const line = shade("#aeb9c4", 0.62);
  for (let i = 0; i <= 4; i++) k.box([0.07, 0.006, 4.9], [39.9 + i * 2.2, 0.056, 23.2], line);
  for (const z of [20.75, 23.2, 25.65]) k.box([8.87, 0.006, 0.07], [44.3, 0.056, z], line);
}

function Building() {
  const dark = isDark();
  const geo = useBuilt(() => {
    const frame = new Kit(), walls = new Kit(), floor = new Kit(), lamps = new Kit(), matt = new Kit();
    for (const r of COLD_ROOMS) {
      const [x0, z0, x1, z1] = r.bounds;
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0;
      roomFrame(frame, r);
      wallFace(walls, w - 0.1, cx, z1 - T, Math.PI);
      wallFace(walls, d - 0.1, x0 + T, cz, Math.PI / 2);
      wallFace(walls, d - 0.1, x1 - T, cz, -Math.PI / 2);
      floor.box([w, 0.03, d], [cx, 0.05, cz], shade("#e4edf3", 0.66));
      for (const f of [0.34, 0.66]) lamps.box([w - 2.4, 0.05, 0.1], [cx, H - 0.215, z0 + d * f], "#d8ebff");
    }
    for (const x of DOCKS) {
      frame.at([x, 0, DOCK_Z], 0, () => matt.at([x, 0, DOCK_Z], 0, () => dockFrame(frame, matt)));
      lamps.cyl(0.06, 0.02, [x + 1.5, 2.55, DOCK_Z - 0.61], "#fff4de", "z", 14);
    }
    dispatchKit(frame);
    return { frame: frame.build(), walls: walls.build(), floor: floor.build(), lamps: lamps.build(), matt: matt.build() };
  }, []);
  const light = useMemo(
    () => COLD_ROOMS.flatMap(({ bounds: [x0, z0, x1, z1] }): Pad[] => [0.34, 0.66].map((f) => ({ x: (x0 + x1) / 2, z: z0 + (z1 - z0) * f, y: 0.08, w: 9, d: 3, spread: 3, color: "#bcdcff", k: 0.5 }))),
    [],
  );
  const contact = useMemo((): Pad[] => {
    const s = (x: number, z: number, w: number, d: number, k = 1): Pad => ({ x, z, w, d, y: 0.075, spread: 0.55, k });
    return [
      ...COLD_ROOMS.flatMap(({ bounds: [x0, z0, x1] }) => [-4.55, 4.55].flatMap((u) => [s((x0 + x1) / 2 + u, z0 + RACK_Z, 6.4, 1.2), s((x0 + x1) / 2 + u, z0 + FLOOR_Z, 6.2, 1.1)])),
      ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => s(41 + (i % 4) * 2.2, 22 + Math.floor(i / 4) * 2.4, 1.4, 1.1)),
      s(53.6, 23.4, 0.9, 1.7), s(54.9, 15, 2, 1.4), s(56.4, 18.9, 1, 2.2),
      ...DOCKS.map((x) => s(x, DOCK_Z + 0.8, 2.6, 2.6)),
    ];
  }, []);
  return (
    <>
      <mesh geometry={geo.frame} castShadow receiveShadow raycast={noRay}>
        <meshStandardMaterial {...surf("paint")} vertexColors />
      </mesh>
      <mesh geometry={geo.matt} castShadow receiveShadow raycast={noRay}>
        <meshStandardMaterial {...surf("rubber")} vertexColors />
      </mesh>
      <mesh geometry={geo.walls} receiveShadow raycast={noRay}>
        <meshStandardMaterial {...surf("panel")} vertexColors emissive="#a9cdee" emissiveIntensity={dark ? 0.09 : 0.24} />
      </mesh>
      <mesh geometry={geo.floor} receiveShadow raycast={noRay}>
        <meshStandardMaterial {...surf("epoxy")} vertexColors />
      </mesh>
      <mesh geometry={geo.lamps} raycast={noRay}>
        <meshBasicMaterial vertexColors toneMapped={false} />
      </mesh>
      <GlowPads pads={light} strength={0.7} />
      <GlowPads pads={contact} mode="shade" />
    </>
  );
}

/** Evaporator fans, all eight in one draw. */
function Fans() {
  const ref = useRef<InstancedMesh>(null);
  const geo = useBuilt(() => {
    const k = new Kit();
    for (let i = 0; i < 5; i++) k.box([0.11, 0.24, 0.012], [Math.sin(i * 1.2566) * 0.14, Math.cos(i * 1.2566) * 0.14, 0], MID, [0.35, 0, -i * 1.2566]);
    k.cyl(0.06, 0.05, [0, 0, 0], PALE, "z", 12);
    return k.build();
  }, []);
  const at = useMemo(() => COLD_ROOMS.flatMap(({ bounds: [x0, , x1, z1] }) => FANS.map((f) => [(x0 + x1) / 2 + f, H - 0.56, z1 - 0.95 - 0.41] as const)), []);
  const first = useRef(true);
  useFrame(({ clock }) => {
    const m = ref.current;
    if (!m) return;
    at.forEach(([x, y, z], i) => {
      o.position.set(x, y, z);
      o.rotation.set(0, 0, clock.elapsedTime * 5 + i);
      o.scale.setScalar(1);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
    if (first.current) {
      first.current = false;
      m.computeBoundingSphere();
    }
  });
  return (
    <instancedMesh ref={ref} args={[geo, undefined, at.length]} raycast={noRay}>
      <meshStandardMaterial {...surf("plastic")} vertexColors />
    </instancedMesh>
  );
}

/* Cold rooms --------------------------------------------------------- */

/** The insulated leaf, hinge at the origin: window, lever handle, strap hinges and a striped kick plate on both faces. */
function leafKit(): BufferGeometry {
  const k = new Kit();
  k.round([DOOR_W - 0.02, DOOR_H - 0.06, 0.14], [DOOR_W / 2, DOOR_H / 2 + 0.03, 0], "#eaf1f6", 0.03);
  for (const f of [-1, 1]) {
    const z = 0.072 * f;
    k.round([0.62, 0.82, 0.03], [DOOR_W / 2, 2.1, z], DARK, 0.012);
    k.round([0.5, 0.7, 0.034], [DOOR_W / 2, 2.1, z], "#3c5a70", 0.012);
    k.box([DOOR_W - 0.1, 0.34, 0.012], [DOOR_W / 2, 0.36, z], WARN);
    for (let i = 0; i < 9; i++) k.box([0.13, 0.4, 0.014], [0.24 + i * 0.315, 0.36, z], DARK, [0, 0, -0.62]);
    k.box([DOOR_W - 0.1, 0.07, 0.018], [DOOR_W / 2, 0.555, z], "#eaf1f6");
    k.box([DOOR_W - 0.1, 0.07, 0.018], [DOOR_W / 2, 0.165, z], "#eaf1f6");
    k.round([0.07, 0.5, 0.05], [DOOR_W - 0.24, 1.25, z + 0.05 * f], "#59636f", 0.02);
    for (const y of [1.08, 1.42]) k.box([0.05, 0.05, 0.09], [DOOR_W - 0.24, y, z + 0.03 * f], DARK);
    for (const y of [0.85, 2.75]) k.round([0.6, 0.09, 0.03], [0.32, y, z], MID, 0.012);
  }
  return k.build();
}

function ColdRoom({ room: { id, bounds } }: { room: Room }) {
  const [x0, z0, x1, z1] = bounds;
  const cx = (x0 + x1) / 2;
  const doorOpen = useTwin((s) => (s.sim.assets[id]?.metrics.doorOpen?.value ?? 0) > 0.5);
  const door = useRef<Group>(null);
  const leaf = useBuilt(leafKit, []);
  useFrame((_, dt) => {
    if (door.current) door.current.rotation.y += ((doorOpen ? -1.4 : 0) - door.current.rotation.y) * Math.min(1, dt * 3);
  });
  return (
    <Pickable id={id}>
      <mesh position={[cx, H / 2, (z0 + z1) / 2]} visible={false}>
        <boxGeometry args={[x1 - x0, H, z1 - z0]} />
      </mesh>
      {/* door on the corridor side */}
      <group ref={door} position={[cx - DOOR_W / 2, 0.04, z0]}>
        <mesh geometry={leaf} castShadow receiveShadow>
          {/* An open door turns amber, as an alert you can see from the site view. */}
          <meshStandardMaterial {...surf("paint")} vertexColors color={doorOpen ? "#ffc861" : "#ffffff"} emissive={doorOpen ? "#ffb03a" : "#a9cdee"} emissiveIntensity={doorOpen ? 0.18 : isDark() ? 0.05 : 0} />
        </mesh>
      </group>
      {doorOpen ? <OpenDoorway x={cx} z={z0} /> : null}
      <StatusLight id={id} position={[x1 - 0.8, H + 0.1, z0 + 0.8]} radius={0.22} />
    </Pickable>
  );
}

const WISPS = 12;

/** Only while the door stands open: the strip curtain, and cold air rolling out along the floor. */
function OpenDoorway({ x, z }: { x: number; z: number }) {
  const mist = useRef<InstancedMesh>(null);
  const spot = useBuilt(softSpot, []);
  const strips = useBuilt(() => {
    const k = new Kit();
    for (let i = 0; i < 13; i++) k.add(new PlaneGeometry(0.25, DOOR_H - 0.12), "#b9d9ea", [-1.38 + i * 0.23, DOOR_H / 2 + 0.05, 0.3 + (i % 2) * 0.03], [0.015 * Math.sin(i * 2), 0.12 * Math.sin(i * 5), 0]);
    return k.build();
  }, []);
  useFrame(({ clock }) => {
    const m = mist.current;
    if (!m) return;
    for (let i = 0; i < WISPS; i++) {
      const t = (clock.elapsedTime * 0.09 + i / WISPS) % 1;
      const s = (1.5 + t * 1.8) * Math.min(1, t * 5, (1 - t) * 2.5);
      o.position.set((hash(i) - 0.5) * 1.7 * (1 + t * 0.7), 0.5 - t * 0.38 + (i % 3) * 0.04, 0.7 - t * 3.2);
      o.rotation.set(-Math.PI / 2 + 0.25, 0, i);
      o.scale.set(s * 1.9, s * 1.3, 1);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
  });
  return (
    <group position={[x, 0, z]}>
      <mesh geometry={strips} raycast={noRay} renderOrder={3}>
        <meshStandardMaterial vertexColors roughness={0.15} transparent opacity={0.3} side={DoubleSide} forceSinglePass depthWrite={false} />
      </mesh>
      <instancedMesh ref={mist} args={[undefined, undefined, WISPS]} frustumCulled={false} raycast={noRay} renderOrder={4}>
        <planeGeometry />
        <meshBasicMaterial color="#dcecf8" alphaMap={spot} transparent opacity={isDark() ? 0.13 : 0.3} depthWrite={false} toneMapped={false} />
      </instancedMesh>
    </group>
  );
}

/* Docks -------------------------------------------------------------- */

/** Sectional doors: five panels a door run up the jambs and back overhead. Raised while the truck loads, down once it is sealed and gone. */
function DockDoors() {
  const ref = useRef<InstancedMesh>(null);
  const lift = useRef(new Float32Array(DOCKS.length).fill(-1));
  const geo = useBuilt(() => {
    const k = new Kit();
    k.round([2.66, PANEL_H - 0.012, 0.06], [0, PANEL_H / 2, 0], "#dfe6ec", 0.018);
    for (const f of [-1, 1]) {
      k.box([2.5, 0.025, 0.006], [0, PANEL_H * 0.36, 0.031 * f], MID);
      k.box([2.5, 0.025, 0.006], [0, PANEL_H * 0.66, 0.031 * f], MID);
    }
    for (const x of [-1.2, 0, 1.2]) k.box([0.07, PANEL_H - 0.03, 0.03], [x, PANEL_H / 2, -0.04], "#b4bec8");
    return k.build();
  }, []);
  useFrame((_, dt) => {
    const m = ref.current;
    if (!m) return;
    const { assets } = twin().sim;
    let moved = false;
    DOCKS.forEach((x, i) => {
      const goal = assets[`TRK-${i + 1}`]?.activity.startsWith("Sealed") ? 0 : 2.15;
      const now = lift.current[i];
      const next = now < 0 ? goal : now + (goal - now) * Math.min(1, dt * 0.8);
      if (Math.abs(next - now) < 1e-4) return;
      moved = true;
      lift.current[i] = next;
      for (let j = 0; j < DOOR_PANELS; j++) {
        // Bottom edge of the panel, measured along the track; past the bend it lies flat.
        const bend = 3.12, a = 0.08 + j * PANEL_H + next;
        const [y0, z0] = track(a, bend), [y1, z1] = track(a + PANEL_H, bend);
        o.position.set(x, y0, DOCK_Z - 0.14 - z0);
        o.rotation.set(-Math.atan2(z1 - z0, y1 - y0), 0, 0);
        o.scale.setScalar(1);
        o.updateMatrix();
        m.setMatrixAt(i * DOOR_PANELS + j, o.matrix);
      }
    });
    if (moved) {
      m.instanceMatrix.needsUpdate = true;
      m.computeBoundingSphere();
    }
  });
  return (
    <instancedMesh ref={ref} args={[geo, undefined, DOCKS.length * DOOR_PANELS]} castShadow receiveShadow raycast={noRay}>
      <meshStandardMaterial {...surf("paint")} vertexColors />
    </instancedMesh>
  );
}

/** Height and set-back at a distance along the door track. */
const track = (s: number, bend: number): [number, number] => (s <= bend ? [s, 0] : [bend + Math.min(0.24, (s - bend) * 0.5), s - bend]);
