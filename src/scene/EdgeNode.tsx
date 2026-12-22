import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { BufferAttribute, Color, DataTexture, type InstancedMesh, LinearFilter, LinearMipmapLinearFilter, Object3D, PlaneGeometry, RepeatWrapping, RGBAFormat, SRGBColorSpace } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { C, isDark } from "@/lib/theme";
import { GlowPads } from "./glow";
import { Pickable } from "./primitives";
import { surf } from "./surfaces";
import { box, drum, hoop, Kit, lettering, type P3, pipe } from "./yard-kit";

/**
 * The LUNA edge node: a dark, eased cabinet with one continuous amber line
 * that climbs the door and circles the lid. Doors are perforated front and
 * back (as on a real rack), so it reads the same from either side of the row.
 */
const W = 1.3, H = 2.1, D = 1.05;
/** The clear corner past the end of the last crop row. */
const AT: P3 = [-2.75, 0, 31.1];
/** Twelve lamps on each door. */
const LEDS = 12;
const tmp = new Object3D();
const tmpColor = new Color();
const PADS = [{ x: 0, z: 0, w: W, d: D, spread: 0.8, color: C.luna }];

/** Pitch of the hole pattern in metres (one tile, two staggered holes). */
const HOLE: [number, number] = [0.034, 0.06];

/** Staggered round holes, one tile. The mipmaps are made here, so it settles to an even grey from afar. */
function perforated() {
  const w = 32, h = 64, data = new Uint8Array(w * h * 4);
  const [pw, ph] = HOLE;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = ((x + 0.5) / w) * pw, v = ((y + 0.5) / h) * ph;
      const d = Math.min(Math.hypot(u - pw / 2, v - ph / 2), ...[0, pw].flatMap((cx) => [0, ph].map((cy) => Math.hypot(u - cx, v - cy))));
      const c = 22 + 215 * Math.min(1, Math.max(0, (d - 0.0105) / 0.002));
      data.set([c, c, c, 255], (y * w + x) * 4);
    }
  const mipmaps = [{ data, width: w, height: h }];
  for (let l = mipmaps[0]; l.width * l.height > 1; l = mipmaps[mipmaps.length - 1]) {
    const mw = Math.max(1, l.width >> 1), mh = Math.max(1, l.height >> 1), out = new Uint8Array(mw * mh * 4);
    for (let y = 0; y < mh; y++)
      for (let x = 0; x < mw; x++) {
        const at = (dx: number, dy: number) => l.data[(Math.min(l.height - 1, y * 2 + dy) * l.width + Math.min(l.width - 1, x * 2 + dx)) * 4];
        const c = (at(0, 0) + at(1, 0) + at(0, 1) + at(1, 1)) / 4;
        out.set([c, c, c, 255], (y * mw + x) * 4);
      }
    mipmaps.push({ data: out, width: mw, height: mh });
  }
  const t = new DataTexture(data, w, h, RGBAFormat);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = false;
  t.mipmaps = mipmaps;
  t.anisotropy = 4;
  t.colorSpace = SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

function build() {
  const dark = isDark();
  const body = dark ? "#3a3d42" : "#33363b", trim = dark ? "#565a61" : "#4e5258", ink = "#141517", zinc = "#a9adb2";
  const k = new Kit();
  // Plinth, carcass and floating lid: the amber line sits in the gap between them.
  k.add("body", ink, box(W - 0.12, 0.12, D - 0.12, 0.015));
  k.add("body", body, box(W, H - 0.17, D, 0.045), [0, 0.09, 0]);
  k.add("body", ink, box(W - 0.14, 0.08, D - 0.14, 0.01), [0, H - 0.09, 0]);
  k.add("body", body, box(W, 0.05, D, 0.02), [0, H, 0]);
  for (const x of [-0.5, 0.5]) for (const z of [-0.38, 0.38]) k.add("body", ink, drum(0.05, 0.06, 10), [x, 0, z]);
  // Side panels: a pressed field with cooling louvres.
  for (const s of [-1, 1]) {
    k.add("body", trim, box(0.012, 1.56, 0.8, 0.005), [s * (W / 2 + 0.002), 0.3, 0]);
    for (let i = 0; i < 9; i++) k.add("body", ink, box(0.02, 0.022, 0.62, 0.006), [s * (W / 2 + 0.008), 0.42 + i * 0.055, 0]);
    k.add("body", ink, box(0.02, 0.03, 0.2, 0.008), [s * (W / 2 + 0.008), 1.6, 0]);
  }
  // Roof: exhaust fans, uplink antenna, cable glands and the drop from the truss.
  for (const x of [-0.27, 0.09]) {
    k.add("body", ink, drum(0.15, 0.022, 20, 0.005), [x, H + 0.05, 0.1]);
    k.add("body", trim, hoop(0.15, H + 0.062, 0.024, 0.014, 20), [x, 0, 0.1]);
    for (let i = 0; i < 3; i++) k.add("body", trim, box(0.28, 0.008, 0.012, 0.002), [x, H + 0.074, 0.1], (i * Math.PI) / 3);
  }
  k.add("body", trim, drum(0.045, 0.03, 10), [0.5, H + 0.05, -0.36]);
  k.add("body", ink, drum(0.016, 0.34, 8), [0.5, H + 0.07, -0.36]);
  for (const [x, r] of [[0.34, 0.028], [0.42, 0.022], [0.5, 0.028]]) {
    k.add("body", zinc, drum(r + 0.018, 0.05, 8), [x, H + 0.05, 0.34]);
    k.add("body", ink, pipe([[x, H + 0.06, 0.34], [x, 3.95, 0.34], [x - 0.5, 4.1, 0.34]], r, 8, 0.2));
  }
  k.add("body", zinc, box(0.3, 0.03, 0.05, 0.006), [0.42, 3.0, 0.34]);

  const doors: PlaneGeometry[] = [];
  for (const ry of [0, Math.PI]) {
    k.at(0, 0, 0, ry);
    const z = D / 2;
    // Door: frame, perforated field, lamp window, handle, hinges.
    k.add("body", trim, box(1.16, 1.82, 0.03, 0.012), [0, 0.18, z + 0.005]);
    k.add("body", ink, box(0.2, 1.62, 0.01, 0.004), [0.4, 0.28, z + 0.018]);
    k.add("body", zinc, box(0.03, 0.34, 0.03, 0.01), [0.265, 0.9, z + 0.045]);
    for (const y of [0.92, 1.2]) k.add("body", zinc, box(0.026, 0.026, 0.04, 0.006), [0.265, y, z + 0.025]);
    for (const y of [0.4, 1.02, 1.64]) k.add("body", zinc, box(0.03, 0.1, 0.03, 0.008), [-0.585, y, z + 0.015]);
    // The light line up the hinge side, and the name in the same amber.
    k.add("line", C.luna, box(0.045, 1.94, 0.014, 0.004), [-0.5, 0.1, z + 0.018]);
    k.add("body", ink, box(0.62, 0.2, 0.008, 0.003), [-0.12, 1.72, z + 0.019]);
    k.add("line", C.luna, lettering("LUNA", 0.115, 1), [-0.12, 1.82, z + 0.029]);
    const g = new PlaneGeometry(0.62, 1.36);
    const uv = g.attributes.uv as BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * 0.62) / HOLE[0], (uv.getY(i) * 1.36) / HOLE[1]);
    doors.push(g.translate(-0.12, 0.99, z + 0.022).rotateY(ry) as PlaneGeometry);
  }
  k.at(0, 0, 0);
  // The line's crown: a band round the neck, and a frame let into the lid so it also shows from above.
  k.add("line", C.luna, box(W - 0.07, 0.05, D - 0.07, 0.006), [0, H - 0.055, 0]);
  for (const s of [-1, 1]) {
    k.add("line", C.luna, box(W - 0.1, 0.012, 0.07, 0.004), [0, H + 0.044, s * (D / 2 - 0.07)]);
    k.add("line", C.luna, box(0.07, 0.012, D - 0.21, 0.004), [s * (W / 2 - 0.07), H + 0.044, 0]);
  }
  const { body: shell, line } = k.build();
  const door = mergeGeometries(doors);
  doors.forEach((g) => g.dispose());
  return { shell, line, door };
}

export function EdgeNode() {
  const leds = useRef<InstancedMesh>(null);
  const geo = useMemo(build, []);
  const holes = useMemo(perforated, []);
  useEffect(
    () => () => {
      Object.values(geo).forEach((g) => g.dispose());
      holes.dispose();
    },
    [geo, holes],
  );
  useFrame(({ clock }) => {
    const m = leds.current;
    if (!m) return;
    for (let i = 0; i < LEDS; i++) {
      const on = Math.sin(clock.elapsedTime * (6 + i) + i * 3) > 0.1;
      tmpColor.set(on ? (i % 4 === 0 ? C.luna : "#4ade80") : "#1f2937");
      m.setColorAt(i, tmpColor);
      m.setColorAt(i + LEDS, tmpColor);
    }
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  });
  useLayoutEffect(() => {
    const m = leds.current;
    if (!m) return;
    for (let i = 0; i < LEDS * 2; i++) {
      const s = i < LEDS ? 1 : -1, n = i % LEDS;
      // Two columns in the door's lamp window.
      tmp.position.set(s * (0.36 + (n % 2) * 0.085), 0.42 + Math.floor(n / 2) * 0.26, s * (D / 2 + 0.035));
      tmp.updateMatrix();
      m.setMatrixAt(i, tmp.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
  }, []);
  return (
    <Pickable id="EDGE-01" position={AT}>
      <group userData={{ dynamic: true }}>
        <mesh geometry={geo.shell} castShadow receiveShadow>
          <meshStandardMaterial {...surf("paint")} vertexColors />
        </mesh>
        <mesh geometry={geo.door}>
          <meshStandardMaterial map={holes} color={isDark() ? "#8d9197" : "#7b7f85"} roughness={0.45} metalness={0.4} />
        </mesh>
        <mesh geometry={geo.line}>
          <meshBasicMaterial vertexColors toneMapped={false} />
        </mesh>
        <instancedMesh ref={leds} args={[undefined, undefined, LEDS * 2]}>
          <boxGeometry args={[0.055, 0.05, 0.02]} />
          <meshBasicMaterial toneMapped={false} />
        </instancedMesh>
        <GlowPads pads={PADS} strength={0.7} />
      </group>
    </Pickable>
  );
}
