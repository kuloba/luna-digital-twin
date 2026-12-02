import { forecastTotals, kgShort, useForecast } from "./Forecast";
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
  if (compact) {
    // Laptop widths: the four cards fold into one slim strip so the twin gets the room.
    return (
      <div className="pointer-events-auto absolute top-[72px] left-4 z-20 flex h-[56px] items-stretch panel">
        {defs.map(({ key, ...d }) => (
          <CompactKpi key={key} {...d} />
        ))}
        <CompactVision />
        {mode === "history" ? <LiveOnly className="mr-3 self-center" /> : null}
      </div>
    );
  }
  return (
    <div className="pointer-events-auto absolute top-[72px] left-4 z-20 flex gap-2.5">
      {defs.map(({ key, ...d }) => (
        <Kpi key={key} {...d} />
      ))}
      <VisionCard offLive={mode === "history"} />
    </div>
  );
}

/** Shown on cards that keep reading live while the time bar is in history or forecast. */
function LiveOnly({ className }: { className?: string }) {
  return (
    <span title="This card shows live values; it does not follow the time bar." className={cn("shrink-0 rounded-full bg-[#eef1f4] px-1.5 py-px text-[9.5px] font-medium tracking-[0.04em] whitespace-nowrap text-muted uppercase ring-1 ring-line-2 ring-inset", className)}>
      Live only
    </span>
  );
}

function CompactKpi({ icon, label, value, unit, digits, delta, deltaLabel, note }: Omit<KpiDef, "key">) {
  const up = (delta ?? 0) >= 0;
  return (
    <div className="flex min-w-0 flex-col justify-center gap-1 border-r border-line px-3.5 last:border-r-0">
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
  );
}

function CompactVision() {
  const cv = useTwin((s) => s.sim.cv);
  const flyToZone = useTwin((s) => s.flyToZone);
  const setCvLens = useTwin((s) => s.setCvLens);
  const ready = summarise(Object.values(cv.G1.plants), "TOMATO").readyKg7d + summarise(Object.values(cv.G2.plants), "TOMATO").readyKg7d;
  return (
    <button type="button" onClick={() => (flyToZone("GH"), setCvLens("ripeness"))} title="Open the glasshouse with the crop vision lens" className="flex min-w-0 flex-col justify-center gap-1 px-3.5 text-left transition-colors hover:bg-[#f8fafb]">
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

function Kpi({ icon, label, value, unit, digits, delta, deltaLabel, note, spark }: Omit<KpiDef, "key">) {
  const up = (delta ?? 0) >= 0;
  return (
    <div className="flex w-[184px] flex-col gap-2 px-3.5 pt-3 pb-3 panel 2xl:w-[212px]">
      <div className="flex items-center gap-1.5 text-muted">
        <span className="flex size-5 shrink-0 items-center justify-center rounded-md bg-[#f1f4f7] text-ink-2">{icon}</span>
        <span className="truncate text-[11.5px] font-medium">{label}</span>
      </div>
      <div className="flex items-end justify-between gap-2">
        <div className="flex items-baseline gap-1">
          <Num value={value} digits={digits} className="font-mono text-[24px] leading-none font-medium tracking-[-0.03em] text-ink" />
          <span className="text-[11px] text-muted">{unit}</span>
        </div>
        <Sparkline data={spark.slice(-30)} width={62} height={24} color="#4f6d8f" />
      </div>
      {delta !== undefined ? (
        <div className="flex items-center gap-1.5 text-[11px]">
          <span className={cn("font-mono font-medium tabular", up ? "text-ok" : "text-crit")}>
            {up ? "▲" : "▼"} {formatNumber(Math.abs(delta), 1)}
            {deltaLabel?.startsWith("pts") ? "" : "%"}
          </span>
          <span className="text-faint">{deltaLabel}</span>
        </div>
      ) : (
        <div className="text-[11px] text-faint">{note}</div>
      )}
    </div>
  );
}

function VisionCard({ offLive }: { offLive: boolean }) {
  const cv = useTwin((s) => s.sim.cv);
  const flyToZone = useTwin((s) => s.flyToZone);
  const setCvLens = useTwin((s) => s.setCvLens);
  const g1 = summarise(Object.values(cv.G1.plants), "TOMATO");
  const g2 = summarise(Object.values(cv.G2.plants), "TOMATO");
  const images = cv.G1.imagesToday + cv.G2.imagesToday + cv.G3.imagesToday;
  const rawGb = (images * 4.2) / 1024;
  const ready = g1.readyKg7d + g2.readyKg7d;
  const total = g1.stages.map((v, i) => v + g2.stages[i]);
  const sum = total.reduce((a, b) => a + b, 0);
  const colors = ["#5e9a3a", "#b9b23a", "#e0a23a", "#ea7a46", "#e5553a", "#cf3326"];
  return (
    <button
      type="button"
      onClick={() => {
        flyToZone("GH");
        setCvLens("ripeness");
      }}
      className={cn("group flex w-[220px] flex-col gap-2 px-3.5 pt-3 pb-3 text-left transition hover:-translate-y-px panel 2xl:w-[248px]", offLive && "opacity-70")}
    >
      <div className="flex items-center gap-1.5">
        <span className="flex size-5 items-center justify-center rounded-md bg-luna-soft text-luna-ink">
          <Camera className="size-3.5" />
        </span>
        <span className="text-[11.5px] font-medium text-muted">Crop vision · tomatoes</span>
        {offLive ? <LiveOnly className="ml-auto" /> : <span className="ml-auto rounded-full bg-luna-soft px-1.5 py-px font-mono text-[9.5px] text-luna-ink">EDGE</span>}
      </div>
      <div className="flex items-end justify-between gap-2">
        <div className="flex items-baseline gap-1">
          <Num value={ready / 1000} digits={1} className="font-mono text-[24px] leading-none font-medium tracking-[-0.03em] text-ink" />
          <span className="text-[11px] whitespace-nowrap text-muted">t ready · 7 d</span>
        </div>
        <ForecastSpark />
      </div>
      <div className="flex h-1.5 w-full overflow-hidden rounded-full">
        {total.map((v, i) => (
          <div key={i} style={{ width: `${(v / sum) * 100}%`, background: colors[i] }} />
        ))}
      </div>
      <div className="flex items-center justify-between text-[10.5px] text-faint">
        <span className="font-mono whitespace-nowrap tabular" title="Images stay on the edge node; only plant state syncs">
          {formatNumber(images)} img · {formatNumber(rawGb)} GB<span className="hidden 2xl:inline"> on-site</span>
        </span>
        <span className="text-luna-ink opacity-0 transition group-hover:opacity-100">Open →</span>
      </div>
    </button>
  );
}

/** 14 tiny bars: tomato kg coming ready per day, from the cameras' last pass. Week two is lighter. */
function ForecastSpark() {
  const t = forecastTotals(useForecast(["G1", "G2"]));
  const max = Math.max(...t.days, 1);
  return (
    <div className="flex h-[22px] w-[64px] shrink-0 items-end gap-px" title={`Tomatoes, next 14 days: ${kgShort(t.week1 + t.week2)} (from camera ripeness)`} aria-label="14-day tomato forecast">
      {t.days.map((v, i) => (
        <span key={i} className="min-w-0 flex-1 rounded-t-[1.5px]" style={{ height: `${Math.max(8, (v / max) * 100)}%`, background: i < 7 ? "#e0703f" : "#f1b494" }} />
      ))}
    </div>
  );
}
