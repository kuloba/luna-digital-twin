import { kgShort } from "./Forecast";
import { FruitIcon } from "./fruit-icons";
import { Camera, Sprout, Truck, Bot, Gauge, Award } from "lucide-react";
import type { ReactNode } from "react";
import { cn, formatNumber } from "@/lib/format";
import { CUCUMBER_STAGES, RIPENESS_STAGES, summarise } from "@/sim/cv";
import { useTwin, useViewMode } from "@/sim/store";
import { useCompact } from "@/lib/hud";
import { Num, Sparkline } from "./ui";
import { clockNow } from "@/lib/clock";
import { useLook } from "@/lib/look";

interface KpiDef { key: string; icon: ReactNode; label: string; value: number; unit: string; digits: number; delta?: number; deltaLabel?: string; note?: string; spark: number[] }

export function KpiStrip() {
  const role = useTwin((s) => s.role);
  const k = useTwin((s) => s.sim.kpis);
  const mode = useViewMode();
  const viewDays = useTwin((s) => s.viewDays);
  const compact = useCompact();
  const look = useLook();
  const skin = useTwin((s) => s.skin);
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
  // Scan reads its numbers in the data column; Ember, Halo and Pulse in the context card, where they follow what you look at.
  if (look === "scan" || look === "ember" || look === "halo" || look === "pulse") return null;
  // Classic runs without the cards: the twin gets the top of the canvas (hudInsets and the rail move up with it).
  if (skin === "classic" || skin === "studio" || skin === "atlas") return null;
  if (compact && look !== "field") {
    // Laptop widths: the four cards fold into one slim strip so the twin gets the room.
    return (
      <div data-kpi-strip className="pointer-events-auto absolute top-[72px] left-4 z-20 flex h-[56px] items-stretch panel">
        {defs.map(({ key, ...d }) => (
          <CompactKpi key={key} {...d} />
        ))}
        <CompactVision />
        {mode === "history" ? <LiveOnly className="mr-3 self-center" /> : null}
      </div>
    );
  }
  return (
    <div data-kpi-strip className="pointer-events-auto absolute top-[72px] left-4 z-20 flex gap-2.5">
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
    <span title="This card shows live values; it does not follow the time bar." className={cn("shrink-0 rounded-full bg-panel-3 px-1.5 py-px text-[9.5px] font-medium tracking-[0.04em] whitespace-nowrap text-muted uppercase ring-1 ring-line-2 ring-inset", className)}>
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
        <Num value={value} digits={digits} className="text-[19px] leading-none font-light tracking-[-0.035em] tabular text-ink" />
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

/** Ready-in-7-days per crop. Every crop the cameras watch gets the same row. */
function useCropReady() {
  const cv = useTwin((s) => s.sim.cv);
  const g1 = summarise(Object.values(cv.G1.plants), "TOMATO");
  const g2 = summarise(Object.values(cv.G2.plants), "TOMATO");
  const g3 = summarise(Object.values(cv.G3.plants), "CUCUMBER");
  return [
    { crop: "TOMATO" as const, name: "Tomatoes", where: "G1 · G2", stages: RIPENESS_STAGES, ready: g1.readyKg7d + g2.readyKg7d, mix: g1.stages.map((v, i) => v + g2.stages[i]) },
    { crop: "CUCUMBER" as const, name: "Cucumbers", where: "G3", stages: CUCUMBER_STAGES, ready: g3.readyKg7d, mix: g3.stages },
  ];
}

function CompactVision() {
  const crops = useCropReady();
  const flyToZone = useTwin((s) => s.flyToZone);
  const setCvLens = useTwin((s) => s.setCvLens);
  return (
    <button type="button" onClick={() => (flyToZone("GH"), setCvLens("ripeness"))} title="Open the glasshouse with the crop vision lens" className="flex min-w-0 flex-col justify-center gap-1 px-3.5 text-left transition-colors hover:bg-panel-2">
      <div className="flex items-center gap-1.5 text-muted">
        <Camera className="size-3 text-luna-ink" />
        <span className="text-[11px] font-medium whitespace-nowrap">Crop vision · ready 7 d</span>
        <span className="rounded-full bg-luna-soft px-1.5 py-px font-mono text-[9px] text-luna-ink">EDGE</span>
      </div>
      <div className="flex items-center gap-3 whitespace-nowrap">
        {crops.map((c) => (
          <span key={c.crop} className="flex items-center gap-1" title={`${c.name} ready in the next 7 days`}>
            <FruitIcon crop={c.crop} color={c.stages[c.crop === "TOMATO" ? 5 : 4].color} size={15} className="shrink-0" />
            <span className="font-mono text-[14px] leading-none font-medium tracking-[-0.03em] text-ink">{kgShort(c.ready)}</span>
          </span>
        ))}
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
    <div className="flex w-[184px] flex-col gap-1.5 px-3.5 pt-2.5 pb-2.5 panel">
      <div className="flex items-center gap-1.5 text-muted">
        <span className="flex size-5 shrink-0 items-center justify-center rounded-md bg-panel-3 text-ink-2">{icon}</span>
        <span className="truncate text-[11.5px] font-medium">{label}</span>
      </div>
      <div className="flex items-end justify-between gap-2">
        <div className="flex items-baseline gap-1">
          <Num value={value} digits={digits} className="text-[28px] leading-none font-light tracking-[-0.035em] tabular text-ink" />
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
  const crops = useCropReady();
  const flyToZone = useTwin((s) => s.flyToZone);
  const setCvLens = useTwin((s) => s.setCvLens);
  return (
    <button
      type="button"
      onClick={() => {
        flyToZone("GH");
        setCvLens("ripeness");
      }}
      title="Open the glasshouse with the crop vision lens"
      className={cn("group flex w-[260px] flex-col gap-1.5 px-3.5 pt-2.5 pb-2.5 text-left transition hover:-translate-y-px panel", offLive && "opacity-70")}
    >
      <div className="flex items-center gap-1.5">
        <span className="flex size-5 items-center justify-center rounded-md bg-luna-soft text-luna-ink">
          <Camera className="size-3.5" />
        </span>
        <span className="text-[11.5px] font-medium text-muted">Crop vision</span>
        <span className="text-[11px] text-faint">· ready in 7 d</span>
        {offLive ? <LiveOnly className="ml-auto" /> : <span className="ml-auto rounded-full bg-luna-soft px-1.5 py-px font-mono text-[9.5px] text-luna-ink">EDGE</span>}
      </div>
      <div className="mt-auto flex flex-col gap-1.5">
        {crops.map((c) => {
          const sum = c.mix.reduce((x, y) => x + y, 0) || 1;
          return (
            <div key={c.crop} className="flex items-center gap-2" title={`${c.name} (${c.where}): ${kgShort(c.ready)} ready in 7 days. Bar: ${c.crop === "TOMATO" ? "green to red" : "set to pick size"}.`}>
              <FruitIcon crop={c.crop} color={c.stages[c.crop === "TOMATO" ? 5 : 4].color} size={18} className="shrink-0" />
              <span className="w-[62px] shrink-0 text-[11px] font-medium text-ink-2">{c.name}</span>
              <div className="flex h-1.5 min-w-0 flex-1 overflow-hidden rounded-full">
                {c.mix.map((v, i) => (
                  <div key={i} style={{ width: `${(v / sum) * 100}%`, background: c.stages[i].color }} />
                ))}
              </div>
              <span className="w-[56px] shrink-0 text-right font-mono text-[15px] leading-none font-medium tracking-[-0.03em] text-ink tabular">{kgShort(c.ready)}</span>
            </div>
          );
        })}
      </div>
    </button>
  );
}
