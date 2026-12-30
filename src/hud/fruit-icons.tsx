import { Leaf, LeafyGreen, Salad, Sprout } from "lucide-react";
import type { SVGProps } from "react";
import { cropColor } from "@/lib/theme";
import type { CropType } from "@/sim/types";

/**
 * Drawn fruit glyphs for crop vision. Ripeness reads as fruit (a tomato with
 * its green calyx, a cucumber) rather than as a bare colour swatch, so the
 * crop lens never looks like the climate heat map, which uses similar hues.
 */

const CALYX = "#2f6e22";
const STEM = "#44702a";

/** Five sepals seen from slightly above: a flattened star around the stem. */
const SEPALS = (() => {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const a = (-90 + i * 36 + 18) * (Math.PI / 180);
    const r = i % 2 ? 0.17 : 0.72;
    pts.push(`${(Math.cos(a) * r).toFixed(3)},${(-0.7 + Math.sin(a) * r * 0.42).toFixed(3)}`);
  }
  return `M${pts.join("L")}Z`;
})();

const BODY = "M-0.98,0.06C-0.98,-0.55-0.55,-0.82-0.12,-0.76C-0.04,-0.74 0.04,-0.74 0.12,-0.76C0.55,-0.82 0.98,-0.55 0.98,0.06C0.98,0.6 0.55,0.92 0,0.92C-0.55,0.92-0.98,0.6-0.98,0.06Z";
const SHADE = "M0.98,0.06C0.98,0.6 0.55,0.92 0,0.92C-0.55,0.92-0.98,0.6-0.98,0.06C-0.7,0.5-0.3,0.68 0.1,0.66C0.5,0.62 0.82,0.4 0.98,0.06Z";

/** The tomato parts in a unit box (about -1…1), for use inside another SVG. */
export function TomatoParts({ color }: { color: string }) {
  return (
    <>
      <path d={BODY} fill={color} />
      <path d={SHADE} fill="#000" opacity={0.13} />
      <path d="M-0.22,-0.72C-0.1,-0.3-0.1,0.3-0.2,0.86M0.22,-0.72C0.1,-0.3 0.1,0.3 0.2,0.86" stroke="#000" strokeWidth={0.05} opacity={0.07} fill="none" />
      <ellipse cx={-0.45} cy={-0.28} rx={0.2} ry={0.12} transform="rotate(-38 -0.45 -0.28)" fill="#fff" opacity={0.55} />
      <path d={SEPALS} fill={CALYX} />
      <path d="M-0.05,-0.72L-0.07,-1.02Q0,-1.1 0.07,-1.03L0.05,-0.72Z" fill={STEM} />
    </>
  );
}

/** A cucumber lying on a slight diagonal, in the same unit box. */
export function CucumberParts({ color }: { color: string }) {
  return (
    <g transform="rotate(-32)">
      <rect x={-1.02} y={-0.36} width={2.04} height={0.72} rx={0.36} fill={color} />
      <path d="M-0.9,0.2C-0.4,0.34 0.4,0.34 0.9,0.2L0.9,0.2C0.8,0.36 0.5,0.36 0,0.36C-0.5,0.36-0.8,0.36-0.9,0.2Z" fill="#000" opacity={0.14} />
      <path d="M-0.7,-0.16H0.55" stroke="#fff" strokeWidth={0.09} strokeLinecap="round" opacity={0.42} />
      {[-0.6, -0.2, 0.2, 0.6].map((x) => (
        <circle key={x} cx={x} cy={0.08} r={0.045} fill="#fff" opacity={0.45} />
      ))}
      <path d="M-1.02,0C-1.14,-0.06-1.18,0.06-1.1,0.1" stroke={STEM} strokeWidth={0.12} strokeLinecap="round" fill="none" />
    </g>
  );
}

type IconProps = { color: string; size?: number; title?: string } & Omit<SVGProps<SVGSVGElement>, "color">;

export function TomatoIcon({ color, size = 16, title, ...rest }: IconProps) {
  return (
    <svg viewBox="-1.1 -1.14 2.2 2.2" width={size} height={size} aria-hidden={title ? undefined : true} role={title ? "img" : undefined} {...rest}>
      {title ? <title>{title}</title> : null}
      <TomatoParts color={color} />
    </svg>
  );
}

export function CucumberIcon({ color, size = 16, title, ...rest }: IconProps) {
  return (
    <svg viewBox="-1.15 -1.1 2.3 2.2" width={size} height={size} aria-hidden={title ? undefined : true} role={title ? "img" : undefined} {...rest}>
      {title ? <title>{title}</title> : null}
      <CucumberParts color={color} />
    </svg>
  );
}

/** The right glyph for a crop. */
export function FruitIcon({ crop, ...p }: IconProps & { crop: "TOMATO" | "CUCUMBER" }) {
  return crop === "TOMATO" ? <TomatoIcon {...p} /> : <CucumberIcon {...p} />;
}

/** A strawberry in the same unit box: heart-shaped, seeded, with the tomato's sepals. */
function StrawberryIcon({ color, size = 16 }: { color: string; size?: number }) {
  return (
    <svg viewBox="-1.1 -1.14 2.2 2.2" width={size} height={size} aria-hidden>
      <path d="M0,-0.72C0.5,-0.9 0.95,-0.62 0.88,-0.12C0.8,0.4 0.3,0.94 0,0.98C-0.3,0.94-0.8,0.4-0.88,-0.12C-0.95,-0.62-0.5,-0.9 0,-0.72Z" fill={color} />
      {[[-0.42, -0.2], [0.42, -0.2], [0, 0.02], [-0.3, 0.32], [0.3, 0.32], [0, 0.6]].map(([x, y]) => (
        <ellipse key={`${x}${y}`} cx={x} cy={y} rx={0.06} ry={0.09} fill="#fff" opacity={0.75} />
      ))}
      <path d={SEPALS} fill={CALYX} />
      <path d="M-0.05,-0.72L-0.07,-1.02Q0,-1.1 0.07,-1.03L0.05,-0.72Z" fill={STEM} />
    </svg>
  );
}

const LEAVES: Partial<Record<CropType, typeof Leaf>> = { LETTUCE: Salad, BASIL: Leaf, ARUGULA: LeafyGreen, KALE: LeafyGreen, MICROGREENS: Sprout };

/** A small picture of any crop, in that crop's own colour. */
export function CropIcon({ crop, size = 14 }: { crop: CropType; size?: number }) {
  const c = cropColor[crop];
  const color = c.accent ?? c.leaf;
  if (crop === "TOMATO") return <TomatoIcon color={color} size={size} />;
  if (crop === "CUCUMBER") return <CucumberIcon color={color} size={size} />;
  if (crop === "STRAWBERRY") return <StrawberryIcon color={color} size={size} />;
  const L = LEAVES[crop] ?? Leaf;
  return <L size={size} color={color} strokeWidth={2} aria-hidden />;
}
