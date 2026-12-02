import { Html } from "@react-three/drei";
import { X } from "lucide-react";
import { cn, formatNumber } from "@/lib/format";
import { Sparkline, StatusMark, type Mark } from "@/hud/ui";
import { deviation, inBand } from "@/sim/metrics";
import { twin, useTwin, useViewMode, type Pin } from "@/sim/store";
import type { Metric, MetricKey } from "@/sim/types";
import { anchor, useLabelSlot } from "./Tags";

/** Metrics the user pinned: one live card per asset, riding above the thing it measures. */
export function PinnedCards() {
  const pins = useTwin((s) => s.pins);
  const byAsset = new Map<string, MetricKey[]>();
  for (const p of pins) byAsset.set(p.assetId, [...(byAsset.get(p.assetId) ?? []), p.key]);
  return (
    <group>
      {[...byAsset].map(([id, keys]) => (
        <PinCard key={id} assetId={id} keys={keys} />
      ))}
    </group>
  );
}

const markOf = (m: Metric): Mark => (inBand(m) ? "ok" : deviation(m) > 0.35 ? "crit" : "warn");

function PinCard({ assetId, keys }: { assetId: string; keys: MetricKey[] }) {
  const a = useTwin((s) => s.sim.assets[assetId]);
  const mode = useViewMode();
  // Pins outrank ordinary chips and alerts, and always show (prio ≥ 4).
  const [group, setEl] = useLabelSlot(`pin:${assetId}`, 4.2);
  const ms = a ? (keys.map((k) => a.metrics[k]).filter(Boolean) as Metric[]) : [];
  if (!a || !ms.length) return null;
  const worst = ms.map(markOf).sort((x, y) => rank(y) - rank(x))[0];
  return (
    <group ref={group} position={anchor(a)}>
      <Html center zIndexRange={[32, 10]} style={{ pointerEvents: "none" }}>
        <div ref={setEl} className={cn("pin-card pointer-events-auto -translate-y-1/2", worst === "warn" && "pin-card--warn", worst === "crit" && "pin-card--crit")}>
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={() => twin().select(a.id, { fly: true })} className="min-w-0 flex-1 truncate text-left text-[10.5px] text-muted hover:text-ink">
              <span className="font-mono font-medium text-ink">{a.id}</span> · {a.name}
            </button>
            {mode !== "live" ? <span className={cn("font-mono text-[9px] tracking-[0.04em] uppercase", mode === "forecast" ? "text-info-ink" : "text-hist-ink")}>{mode === "forecast" ? "fcst" : "replay"}</span> : null}
          </div>
          {ms.map((m) => (
            <PinRow key={m.key} assetId={a.id} m={m} />
          ))}
        </div>
      </Html>
    </group>
  );
}

const rank = (m: Mark) => (m === "crit" ? 2 : m === "warn" ? 1 : 0);

function PinRow({ assetId, m }: { assetId: string; m: Metric }) {
  const mark = markOf(m);
  const color = mark === "ok" ? "#4f6d8f" : mark === "crit" ? "#dc4a3d" : "#d98a0b";
  return (
    <div className="group/row mt-1.5 flex items-center gap-2 border-t border-line pt-1.5 first-of-type:border-t-0">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1 text-[10px] leading-none text-muted">
          <StatusMark mark={mark} size={6.5} />
          <span className="truncate">{m.label}</span>
        </div>
        <div className="mt-1 flex items-baseline gap-1">
          <span className={cn("font-mono text-[17px] leading-none font-medium tracking-[-0.02em] tabular", mark === "crit" ? "text-crit" : mark === "warn" ? "text-warn-ink" : "text-ink")}>{formatNumber(m.value, m.precision)}</span>
          {m.unit ? <span className="text-[10px] text-muted">{m.unit}</span> : null}
        </div>
      </div>
      <span className="flex flex-col items-end">
        <Sparkline data={m.history.slice(-40)} color={color} width={56} height={15} band={[m.low, m.high]} fill={false} className="shrink-0" />
        <span className="mt-1 font-mono text-[9px] leading-none text-faint tabular">
          {formatNumber(m.low, m.precision)}–{formatNumber(m.high, m.precision)}
        </span>
      </span>
      <button type="button" onClick={() => twin().unpin({ assetId, key: m.key } as Pin)} aria-label={`Unpin ${m.label}`} title="Unpin" className="-mr-1.5 flex size-4 items-center justify-center self-start rounded-[5px] text-faint hover:bg-panel-4 hover:text-ink">
        <X className="size-3" />
      </button>
    </div>
  );
}
