import { Grid } from "@react-three/drei";
import { useMemo } from "react";
import { BufferGeometry, CanvasTexture, ExtrudeGeometry, Float32BufferAttribute, LinearFilter, Shape, SRGBColorSpace } from "three";
import { C, isDark, shade } from "@/lib/theme";
import { PLINTH, PLINTH_H } from "@/sim/layout";

/**
 * The campus sits on a raised plinth so it reads as an object, apart from the
 * ground and the map context around it: a pale slab with a lit band at its
 * foot, a fine highlight along the top edge and a soft pool of light (or
 * shadow, in the light theme) on the ground beneath.
 */
export function Platform() {
  const dark = isDark();
  const [x0, z0, x1, z1] = PLINTH;
  const w = x1 - x0;
  const d = z1 - z0;
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  const BAND = 0.75;

  const body = useMemo(() => extrude(PLINTH, PLINTH.r, PLINTH_H - BAND - 0.02), []);
  const band = useMemo(() => extrude(grow(PLINTH, 0.12), PLINTH.r + 0.12, BAND), []);
  const lip = useMemo(() => outline(PLINTH, PLINTH.r, 96), []);
  const pool = useMemo(() => poolTexture(dark), [dark]);
  const POOL_PAD = 34;

  const top = dark ? C.ground : "#e8ecf0";
  const side = dark ? "#0e1722" : "#d7dee6";
  const bandColor = dark ? "#3d86ff" : "#2f6fe4";

  return (
    <group>
      {/* Ground far below: the canvas colour, so the plinth is what stands out. */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -PLINTH_H - 0.03, 0]}>
        <planeGeometry args={[1600, 1600]} />
        <meshBasicMaterial color={C.bg} toneMapped={false} />
      </mesh>
      {/* The plinth's cast shadow, on its own catcher so the ground keeps the exact canvas colour. */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -PLINTH_H + 0.09, 0]} receiveShadow renderOrder={2}>
        <planeGeometry args={[400, 400]} />
        <shadowMaterial transparent opacity={dark ? 0.35 : 0.1} depthWrite={false} />
      </mesh>
      {/* Light (or shade) pooled on the ground around the foot of the plinth. */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[cx, -PLINTH_H + 0.06, cz]} renderOrder={1}>
        <planeGeometry args={[w + POOL_PAD * 2, d + POOL_PAD * 2]} />
        <meshBasicMaterial map={pool} transparent depthWrite={false} toneMapped={false} />
      </mesh>
      {/* Slab body: top cap and sides take separate materials (ExtrudeGeometry groups 0 and 1). */}
      <mesh geometry={body} position={[0, -PLINTH_H + BAND, 0]} castShadow receiveShadow>
        <meshStandardMaterial attach="material-0" color={top} roughness={1} />
        <meshStandardMaterial attach="material-1" color={side} roughness={0.85} />
      </mesh>
      {/* The lit band at the foot. */}
      <mesh geometry={band} position={[0, -PLINTH_H, 0]}>
        <meshBasicMaterial attach="material-0" color={bandColor} toneMapped={false} />
        <meshBasicMaterial attach="material-1" color={bandColor} toneMapped={false} />
      </mesh>
      {/* Hairline highlight along the top edge. */}
      <lineLoop geometry={lip} position={[0, -0.015, 0]}>
        <lineBasicMaterial color={dark ? "#5f9bff" : "#ffffff"} transparent opacity={dark ? 0.55 : 0.95} />
      </lineLoop>
      <Grid
        position={[cx, -0.01, cz]}
        args={[w - 5, d - 5]}
        cellSize={2}
        cellThickness={0.5}
        cellColor={shade("#d3dae1", 0.9, "#111a25")}
        sectionSize={10}
        sectionThickness={0.9}
        sectionColor={shade("#c2cbd5", 0.86, "#111a25")}
        fadeDistance={400}
        fadeStrength={0}
      />
    </group>
  );
}

type Rect = readonly [number, number, number, number] & { r?: number };

function grow([x0, z0, x1, z1]: Rect, by: number): Rect {
  return [x0 - by, z0 - by, x1 + by, z1 + by];
}

/** Rounded rectangle in the XY plane, with y = -z so that after the -90° X turn it lands on the ground. */
function roundedShape([x0, z0, x1, z1]: Rect, r: number) {
  const s = new Shape();
  const ya = -z1; // south edge
  const yb = -z0; // north edge
  s.moveTo(x0 + r, ya);
  s.lineTo(x1 - r, ya);
  s.quadraticCurveTo(x1, ya, x1, ya + r);
  s.lineTo(x1, yb - r);
  s.quadraticCurveTo(x1, yb, x1 - r, yb);
  s.lineTo(x0 + r, yb);
  s.quadraticCurveTo(x0, yb, x0, yb - r);
  s.lineTo(x0, ya + r);
  s.quadraticCurveTo(x0, ya, x0 + r, ya);
  return s;
}

function extrude(rect: Rect, r: number, depth: number) {
  const g = new ExtrudeGeometry(roundedShape(rect, r), { depth, bevelEnabled: false, curveSegments: 10 });
  g.rotateX(-Math.PI / 2);
  return g;
}

function outline(rect: Rect, r: number, n: number) {
  const pts = roundedShape(rect, r).getSpacedPoints(n);
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pts.flatMap((p) => [p.x, 0, -p.y]), 3));
  return g;
}

/** A blurred rounded-rect glow (dark theme) or contact shade (light theme), drawn once to a canvas. */
function poolTexture(dark: boolean) {
  const [x0, z0, x1, z1] = PLINTH;
  const pad = 34;
  const W = x1 - x0 + pad * 2;
  const D = z1 - z0 + pad * 2;
  const k = 6; // px per metre
  const cv = document.createElement("canvas");
  cv.width = Math.round(W * k);
  cv.height = Math.round(D * k);
  const g = cv.getContext("2d")!;
  const rect = (inset: number) => {
    const r = (PLINTH.r + 2) * k;
    const x = (pad - inset) * k;
    const y = (pad - inset) * k;
    const w = (x1 - x0 + inset * 2) * k;
    const h = (z1 - z0 + inset * 2) * k;
    g.beginPath();
    g.roundRect(x, y, w, h, r);
  };
  if (dark) {
    g.filter = `blur(${11 * k}px)`;
    g.fillStyle = "rgba(61,134,255,0.55)";
    rect(3);
    g.fill();
    g.filter = `blur(${2.5 * k}px)`;
    g.fillStyle = "rgba(90,155,255,0.75)";
    rect(1);
    g.fill();
  } else {
    g.filter = `blur(${12 * k}px)`;
    g.fillStyle = "rgba(47,111,228,0.16)";
    rect(4);
    g.fill();
    g.filter = `blur(${3 * k}px)`;
    g.fillStyle = "rgba(30,41,59,0.16)";
    rect(0.5);
    g.fill();
  }
  const t = new CanvasTexture(cv);
  t.colorSpace = SRGBColorSpace;
  t.minFilter = LinearFilter;
  return t;
}
