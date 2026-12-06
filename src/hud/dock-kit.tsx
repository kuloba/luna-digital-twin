import type { ReactNode } from "react";
import { cn, formatNumber } from "@/lib/format";
import { deviation, inBand } from "@/sim/metrics";
import { twin, useTwin } from "@/sim/store";
import type { Asset, Metric, SimState } from "@/sim/types";
import type { LookId } from "@/lib/skins";
import { statusLabel } from "@/lib/theme";
import { pinDrag } from "./pins";

/**
 * Small parts the dock pages share (Ember, Eleven, Halo, Pulse): cards that
 * fly to their asset, light numerals like the context card's, a status tag
 * and a band gauge that shows where a reading sits against its target.
 */

export type DockTone = "ok" | "warn" | "crit" | "info" | "idle";

/** A big number with its tail (decimals, thousands) dimmed, in the look's numeral face. */
export function BigNum({ value, digits = 0, unit, className, unitClass }: { value: number; digits?: number; unit?: string; className?: string; unitClass?: string }) {
  const s = formatNumber(value, digits);
  const cut = s.search(/[.,]/);
  const comma = cut >= 0 && s[cut] === ",";
  const head = cut < 0 ? s : comma ? s.slice(0, cut + 1) : s.slice(0, cut);
  const tail = cut < 0 ? "" : comma ? s.slice(cut + 1) : s.slice(cut);
  return (
    <span className="inline-flex items-baseline gap-1 whitespace-nowrap">
      <span data-dk-num className={cn("leading-none font-[300] tracking-[-0.035em] text-ink tabular [font-family:var(--lk-num,inherit)]", className)}>
        {head}
        {tail ? <span className="opacity-45">{tail}</span> : null}
      </span>
      {unit ? <span className={cn("text-[11.5px] text-muted", unitClass)}>{unit}</span> : null}
    </span>
  );
}

/** Live state of one asset in words, with its tone: open alerts win over the asset's own status. */
export function assetState(a: Asset | undefined, sim: SimState): { tone: DockTone; label: string } {
  if (!a) return { tone: "idle", label: "—" };
  const alert = sim.alerts.find((x) => x.assetId === a.id && x.status !== "RESOLVED");
  if (alert) return alert.status === "RESOLVING" ? { tone: "info", label: "Recovering" } : alert.severity === "CRITICAL" ? { tone: "crit", label: "Critical" } : { tone: "warn", label: "Warning" };
  const tone: DockTone = a.status === "WATCH" ? "warn" : a.status === "ALERT" ? "crit" : a.status === "CHARGING" ? "info" : a.status === "IDLE" ? "idle" : "ok";
  return { tone, label: statusLabel[a.status] };
}

const DOT: Record<DockTone, string> = { ok: "bg-ok", warn: "bg-warn", crit: "bg-crit", info: "bg-[#3f7fd6]", idle: "bg-faint" };
const TXT: Record<DockTone, string> = { ok: "text-muted", warn: "text-warn-ink", crit: "text-crit", info: "text-muted", idle: "text-faint" };

export function StatusTag({ tone, label, className }: { tone: DockTone; label: string; className?: string }) {
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1.5 text-[11px] leading-none font-medium whitespace-nowrap", TXT[tone], className)}>
      <span className={cn("size-[6px] rounded-full", DOT[tone], (tone === "warn" || tone === "crit") && "shadow-[0_0_0_3px_color-mix(in_srgb,currentColor_18%,transparent)]")} />
      {label}
    </span>
  );
}

export const StatusDot = ({ tone, className }: { tone: DockTone; className?: string }) => <span className={cn("inline-block size-[6px] shrink-0 rounded-full", DOT[tone], className)} />;

export const metricTone = (m?: Metric): DockTone => (!m || inBand(m) ? "ok" : deviation(m) > 0.35 ? "crit" : "warn");
const VAL_TONE: Record<DockTone, string> = { ok: "", warn: "text-warn-ink", crit: "text-crit", info: "", idle: "" };

/** Click flies to the asset; hover lights it in the twin. */
export function useAssetRow(id: string) {
  const selected = useTwin((s) => s.selectedId === id);
  const hovered = useTwin((s) => s.hoveredId === id);
  return {
    selected,
    hovered,
    props: {
      onClick: () => twin().select(id, { fly: true }),
      onMouseEnter: () => twin().hover(id),
      onMouseLeave: () => twin().hover(undefined),
    },
  };
}

/** One card in a dock strip. */
export function DockCard({ id, tone, children, className }: { id: string; tone?: DockTone; children: ReactNode; className?: string }) {
  const { selected, hovered, props } = useAssetRow(id);
  return (
    <button type="button" data-dock-card data-on={selected || undefined} data-hot={hovered || undefined} data-tone={tone === "warn" || tone === "crit" ? tone : undefined} {...props} className={cn("relative flex min-w-0 flex-col text-left", className)}>
      {children}
    </button>
  );
}

/** A reading you can drag onto the twin as a pin. */
export function PinVal({ id, m, digits, className }: { id: string; m?: Metric; digits?: number; className?: string }) {
  if (!m) return <span className={cn("text-faint", className)}>—</span>;
  const d = digits ?? m.precision;
  // readings that can't go below zero don't show the sim's noise as negatives
  const raw = m.low >= 0 ? Math.max(0, m.value) : m.value;
  const v = Math.abs(raw) < 0.5 * 10 ** -d ? 0 : raw;
  return (
    <span
      {...pinDrag(id, m.key)}
      onClick={(e) => e.stopPropagation()}
      title="Drag onto the twin to pin this reading"
      className={cn("-mx-1 cursor-grab rounded-[5px] px-1 tabular transition-colors hover:bg-select-soft hover:text-select-ink hover:ring-1 hover:ring-select-line active:cursor-grabbing", VAL_TONE[metricTone(m)], className)}
    >
      {formatNumber(v, d)}
    </span>
  );
}

/**
 * Where a reading sits against its target band: a hairline track, the band
 * as a lighter segment, and a tick at the value (amber or red outside it).
 */
export function BandGauge({ m, className }: { m?: Metric; className?: string }) {
  if (!m || !Number.isFinite(m.low) || !Number.isFinite(m.high) || m.high <= m.low) return <span className={cn("block h-[5px]", className)} />;
  const span = m.high - m.low;
  const lo = m.low - span * 0.6;
  const hi = m.high + span * 0.6;
  const f = (v: number) => Math.min(1, Math.max(0, (v - lo) / (hi - lo))) * 100;
  const tone = metricTone(m);
  return (
    <span data-band className={cn("relative block h-[5px]", className)}>
      <span className="absolute inset-x-0 top-[2px] h-px rounded-full bg-line-2" />
      <span data-band-in className="absolute top-[1px] h-[3px] rounded-full" style={{ left: `${f(m.low)}%`, width: `${f(m.high) - f(m.low)}%` }} />
      <span className={cn("absolute top-0 h-[5px] w-[3px] -translate-x-1/2 rounded-full transition-[left] duration-700", tone === "crit" ? "bg-crit" : tone === "warn" ? "bg-warn" : "bg-ink")} style={{ left: `${f(m.value)}%` }} />
    </span>
  );
}

/** A thin bar for shares and progress. */
export function Meter({ value, color, className, track = "bg-panel-4" }: { value: number; color?: string; className?: string; track?: string }) {
  return (
    <span className={cn("relative block h-[4px] overflow-hidden rounded-full", track, className)}>
      <span className={cn("absolute inset-y-0 left-0 rounded-full transition-[width] duration-700", !color && "bg-ink-2")} style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%`, background: color }} />
    </span>
  );
}

/** Small caps-free label over a value. */
export function Label({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("block truncate text-[11px] leading-tight text-muted", className)}>{children}</span>;
}

const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

/* The context card's small charts, one per look (moved here so the dock pages can use them too). */

function scale(d: number[]) {
  const lo = Math.min(...d);
  const hi = Math.max(...d);
  return (v: number) => (hi - lo < 1e-9 ? 0.5 : (v - lo) / (hi - lo));
}

/** Ember: rounded bars, the latest brightest. */
function Bars({ data }: { data: number[] }) {
  const d = data.slice(-12);
  const f = scale(d);
  return (
    <div className="flex h-full items-end justify-end gap-[4px]">
      {d.map((v, i) => (
        <span key={i} className="w-[5px] shrink-0 rounded-full bg-select transition-[height] duration-700" style={{ height: `${18 + f(v) * 82}%`, opacity: 0.3 + (0.7 * i) / Math.max(1, d.length - 1) }} />
      ))}
    </div>
  );
}

/** Halo: then and now as two blocks, the earlier one hatched, now in the gradient. */
function Compare({ data }: { data: number[] }) {
  const d = data.slice(-40);
  const half = d.slice(0, Math.max(1, Math.floor(d.length / 2)));
  const before = avg(half);
  const now = d[d.length - 1];
  const top = Math.max(Math.abs(before), Math.abs(now)) || 1;
  const h = (v: number) => `${30 + (Math.abs(v) / top) * 70}%`;
  return (
    <div className="flex h-full items-end justify-end gap-[5px]">
      <span data-hatch className="w-[22px] rounded-[7px]" style={{ height: h(before) }} />
      <span data-grad-block className="w-[22px] rounded-[7px]" style={{ height: h(now) }} />
    </div>
  );
}

/** Pulse: each reading a column of dots, lit up to its value. */
function DotCols({ data }: { data: number[] }) {
  const d = data.slice(-14);
  const f = scale(d);
  const rows = 6;
  return (
    <div className="flex h-full items-end justify-end gap-[3px]">
      {d.map((v, i) => {
        const lit = Math.max(1, Math.round(f(v) * rows));
        return (
          <span key={i} className="flex flex-col-reverse gap-[3px]">
            {Array.from({ length: rows }, (_, r) => (
              <span key={r} className={cn("size-[3px] rounded-full", r < lit ? (i === d.length - 1 ? "bg-select" : "bg-ink-2") : "bg-panel-4")} />
            ))}
          </span>
        );
      })}
    </div>
  );
}

export function MiniChart({ look, data }: { look: LookId; data?: number[] }) {
  if (!data || data.length < 2) return null;
  if (look === "halo") return <Compare data={data} />;
  if (look === "pulse") return <DotCols data={data} />;
  return <Bars data={data} />;
}

