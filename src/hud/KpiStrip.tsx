import { Camera, Sprout, Truck, Bot, Gauge, Award } from "lucide-react";
import type { ReactNode } from "react";
import { cn, formatNumber } from "@/lib/format";
import { summarise } from "@/sim/cv";
import { useTwin, useViewMode } from "@/sim/store";
import { useCompact } from "@/lib/hud";
import { Num, Sparkline } from "./ui";
import { clockNow } from "@/lib/clock";

interface KpiDef { key: string; icon: ReactNode; label: string; value: number; unit: string; digits: number; delta?: number; deltaLabel?: string; note?: string; spark: number[] }

export function KpiStrip() {
  const role = useTwin((s) => s.role);
  const k = useTwin((s) => s.sim.kpis);
  const mode = useViewMode();
  const viewDays = useTwin((s) => s.viewDays);
  const compact = useCompact();
  const at = new Date(clockNow() + viewDays * 86_400_000);
  const when = at.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false });
  const dayName = at.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  const share = mode === "forecast" && viewDays > 0.5 ? 1 : paceShare(at);
  const yieldLabel = mode === "history" ? `Harvested by ${when}` : mode === "forecast" ? (share === 1 ? `Harvest forecast · ${dayName}` : `Harvest by ${when} (fcst)`) : "Yield harvested today";
  const defs: KpiDef[] =
    role === "GROWER"
      ? [
          { key: "y", icon: <Sprout className="size-3.5" />, label: yieldLabel, value: k.yieldTodayKg, unit: "kg", digits: 0, delta: (k.yieldTodayKg / (k.yieldPlanKg * share) - 1) * 100, deltaLabel: "vs plan", spark: k.history.yieldTodayKg },
          { key: "t", icon: <Gauge className="size-3.5" />, label: "Active grow towers", value: k.activeTowers, unit: `/ ${k.totalTowers}`, digits: 0, note: "+ 30 glasshouse rows", spark: k.history.activeTowers },
          { key: "g", icon: <Award className="size-3.5" />, label: "Grade-A pack-out", value: k.gradeA, unit: "%", digits: 1, delta: k.gradeA - k.gradeATarget, deltaLabel: "pts vs target", spark: k.history.gradeA },
        ]
      : [
          { key: "th", icon: <Gauge className="size-3.5" />, label: "Line throughput", value: k.traysPerHour, unit: "trays/h", digits: 0, delta: ((k.traysPerHour - 240) / 240) * 100, deltaLabel: "vs plan", spark: k.history.traysPerHour },
          { key: "od", icon: <Truck className="size-3.5" />, label: "On-time dispatch", value: k.onTimeDispatch, unit: "%", digits: 1, delta: k.onTimeDispatch - 97, deltaLabel: "pts vs SLA", spark: k.history.onTimeDispatch },
          { key: "ru", icon: <Bot className="size-3.5" />, label: "Robot utilisation", value: k.robotUtilisation, unit: "%", digits: 0, note: "10 AMRs · 2 harvesters", spark: k.history.robotUtilisation },
        ];
  // One slim strip under the top bar: the twin gets the room, and Today owns the big numbers.
  return (
    <div data-kpi-strip className="pointer-events-auto absolute top-[72px] left-4 z-20 flex h-[56px] items-stretch panel">
      {defs.map(({ key, ...d }) => (
        <CompactKpi key={key} {...d} wide={!compact} />
      ))}
      <CompactVision wide={!compact} />
      {mode === "history" ? <LiveOnly className="mr-3 self-center" /> : null}
    </div>
  );
}

/** Shown on cards that keep reading live while the time bar is in history or forecast. */
function LiveOnly({ className }: { className?: string }) {
  return (
    <span title="This card shows live values; it does not follow the time bar." className={cn("shrink-0 rounded-full bg-panel-3 px-1.5 py-px text-[9.5px] font-medium tracking-[0.04em] whitespace-nowrap text-muted uppercase ring-1 ring-line-2 ring-inset", className)}>
      Live only
    </span>
  );
}

function CompactKpi({ icon, label, value, unit, digits, delta, deltaLabel, note, spark, wide }: Omit<KpiDef, "key"> & { wide?: boolean }) {
  const up = (delta ?? 0) >= 0;
  return (
    <div className={cn("flex min-w-0 items-center gap-3 border-r border-line px-3.5 last:border-r-0", wide && "px-4")}>
    <div className="flex min-w-0 flex-col justify-center gap-1">
      <div className="flex items-center gap-1.5 text-muted">
        <span className="text-ink-2 [&>svg]:size-3">{icon}</span>
        <span className="text-[11px] font-medium whitespace-nowrap">{label}</span>
      </div>
      <div className="flex items-baseline gap-1.5 whitespace-nowrap">
        <Num value={value} digits={digits} className="font-mono text-[17px] leading-none font-medium tracking-[-0.03em] text-ink" />
        <span className="text-[10.5px] text-muted">{unit}</span>
        {delta !== undefined ? (
          <span className={cn("font-mono text-[10.5px] font-medium tabular", up ? "text-ok" : "text-crit")} title={deltaLabel}>
            {up ? "▲" : "▼"} {formatNumber(Math.abs(delta), 1)}
            {deltaLabel?.startsWith("pts") ? "" : "%"}
          </span>
        ) : note ? (
          <span className="text-[10.5px] text-faint">{note.replace("+ 30 glasshouse rows", "+ 30 rows")}</span>
        ) : null}
      </div>
    </div>
      {wide ? <Sparkline data={spark.slice(-30)} width={52} height={20} color="#4f6d8f" /> : null}
    </div>
  );
}

function CompactVision({ wide }: { wide?: boolean }) {
  const cv = useTwin((s) => s.sim.cv);
  const flyToZone = useTwin((s) => s.flyToZone);
  const setCvLens = useTwin((s) => s.setCvLens);
  const ready = summarise(Object.values(cv.G1.plants), "TOMATO").readyKg7d + summarise(Object.values(cv.G2.plants), "TOMATO").readyKg7d;
  return (
    <button type="button" onClick={() => (flyToZone("GH"), setCvLens("ripeness"))} title="Open the glasshouse with the crop vision lens" className={cn("flex min-w-0 flex-col justify-center gap-1 rounded-r-[var(--radius-panel)] px-3.5 text-left transition-colors hover:bg-panel-2", wide && "px-4")}>
      <div className="flex items-center gap-1.5 text-muted">
        <Camera className="size-3 text-luna-ink" />
        <span className="text-[11px] font-medium whitespace-nowrap">Crop vision · tomatoes</span>
      </div>
      <div className="flex items-baseline gap-1.5 whitespace-nowrap">
        <Num value={ready / 1000} digits={1} className="font-mono text-[17px] leading-none font-medium tracking-[-0.03em] text-ink" />
        <span className="text-[10.5px] text-muted">t ready · 7 d</span>
        <span className="rounded-full bg-luna-soft px-1.5 py-px font-mono text-[9px] text-luna-ink">EDGE</span>
      </div>
    </button>
  );
}

/** Share of the day's plan that should be harvested by now (05:00–17:00 ramp). */
function paceShare(d = new Date(clockNow())) {
  const h = d.getHours() + d.getMinutes() / 60;
  return Math.min(1, Math.max(0.18, (h - 5) / 12));
}
