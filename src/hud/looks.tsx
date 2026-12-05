import { motion } from "motion/react";
import { ArrowUp, Award, Camera, Gauge, Sprout } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { clockNow } from "@/lib/clock";
import { cn, formatNumber } from "@/lib/format";
import { useLook } from "@/lib/look";
import { CUCUMBER_STAGES, RIPENESS_STAGES, summarise } from "@/sim/cv";
import { ZONE_BY_ID } from "@/sim/layout";
import { twin, useTwin } from "@/sim/store";
import { kgShort } from "./Forecast";
import { Num } from "./ui";

/**
 * The parts of the whole-app looks that need their own structure (everything
 * that is only styling lives in src/looks.css):
 *
 * - Scan: a readout at the head of the data column, key/value rows and four
 *   hairline traces, as on a survey instrument.
 * - Ember: big glass cards along the bottom with their own charts, and the
 *   "ask anything" line over the twin.
 */

/* ------------------------------------------------------------------ */
/* Scan                                                                */
/* ------------------------------------------------------------------ */

/** A raw hairline trace with a square at the latest value (no fill, no smoothing: it should look measured). */
function Trace({ data, width = 300, height = 44 }: { data: number[]; width?: number; height?: number }) {
  if (data.length < 2) return <svg width={width} height={height} />;
  let lo = Math.min(...data);
  let hi = Math.max(...data);
  if (hi - lo < 1e-6) (hi += 1), (lo -= 1);
  const pad = 4;
  const x = (i: number) => (i / (data.length - 1)) * (width - 8);
  const y = (v: number) => pad + (1 - (v - lo) / (hi - lo)) * (height - pad * 2);
  const d = data.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join("");
  const lx = x(data.length - 1);
  const ly = y(data[data.length - 1]);
  return (
    <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className="block overflow-visible">
      <path d={d} fill="none" stroke="currentColor" strokeWidth={1} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      <rect x={lx - 2.5} y={ly - 2.5} width={5} height={5} fill="currentColor" />
    </svg>
  );
}

/** A deterministic jitter so short histories still read as measured data. */
function grain(data: number[], amt: number) {
  return data.map((v, i) => v + Math.sin(i * 12.9898 + v) * amt * 0.5 + Math.sin(i * 3.1 + 1.7) * amt * 0.3);
}

export function ScanReadout() {
  const look = useLook();
  const focus = useTwin((s) => s.focus);
  const selectedId = useTwin((s) => s.selectedId);
  const k = useTwin((s) => s.sim.kpis);
  const vpd = useTwin((s) => s.sim.assets.G2?.metrics.vpd);
  const tank = useTwin((s) => s.sim.assets["TANK-B"]?.metrics.level);
  const cv = useTwin((s) => s.sim.cv);
  const viewDays = useTwin((s) => s.viewDays);
  if (look !== "scan") return null;
  const scanned = Object.keys(cv.G1.plants).length + Object.keys(cv.G2.plants).length + Object.keys(cv.G3.plants).length;
  const t = new Date(clockNow() + viewDays * 86_400_000);
  const rows: [string, ReactNode][] = [
    ["Site", "Kent CEA"],
    ["Place", focus === "SITE" ? "Campus" : ZONE_BY_ID[focus].short],
    ["Object", selectedId ?? "—"],
    ["Plants scanned", formatNumber(scanned, 0)],
    ["Clock", `${t.toLocaleDateString("en-GB", { day: "2-digit", month: "short" })} ${t.toLocaleTimeString("en-GB", { hour12: false })}`],
  ];
  const traces = [
    { label: "Yield harvested", sub: "kg · today", value: formatNumber(k.yieldTodayKg, 0), data: grain(k.history.yieldTodayKg.slice(-60), (k.yieldPlanKg || 1) * 0.004) },
    { label: "Grade-A pack-out", sub: "% · 30 days", value: formatNumber(k.gradeA, 1), data: grain(k.history.gradeA.slice(-60), 0.25) },
    vpd ? { label: "VPD · G2", sub: "kPa · live", value: formatNumber(vpd.value, 2), data: vpd.history.slice(-60) } : undefined,
    tank ? { label: "Stock tank B", sub: "% full · live", value: formatNumber(tank.value, 0), data: grain(tank.history.slice(-60), 0.4) } : undefined,
  ].filter(Boolean) as { label: string; sub: string; value: string; data: number[] }[];
  return (
    <div data-scan-readout className="shrink-0 border-b border-line">
      <dl className="flex flex-col px-4 pt-1">
        {rows.map(([kk, v]) => (
          <div key={kk} className="flex h-[27px] items-center justify-between border-b border-line font-mono text-[10px] tracking-[0.04em] uppercase last:border-b-0">
            <dt className="text-ink-2">{kk}</dt>
            <dd className="truncate text-muted">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="grid grid-cols-2 gap-x-5 gap-y-3 px-4 pt-3 pb-4">
        {traces.map((tr) => (
          <div key={tr.label} className="min-w-0">
            <div className="flex items-baseline justify-between gap-2 font-mono text-[9.5px] tracking-[0.04em] uppercase">
              <span className="truncate text-ink">{tr.label}</span>
              <span className="text-ink tabular">{tr.value}</span>
            </div>
            <div className="font-mono text-[9px] tracking-[0.04em] text-faint uppercase">{tr.sub}</div>
            <div className="mt-1 text-ink">
              <Trace data={tr.data} height={34} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Ember                                                               */
/* ------------------------------------------------------------------ */

function EmberCard({ icon, tint, title, corner, chart, value, unit, foot, onClick, wide }: { icon: ReactNode; tint: string; title: string; corner: string; chart: ReactNode; value: ReactNode; unit?: string; foot: ReactNode; onClick?: () => void; wide?: boolean }) {
  return (
    <button type="button" onClick={onClick} data-ember-card className={cn("group/card relative flex min-w-0 flex-col overflow-hidden p-5 text-left panel", wide ? "flex-[1.2]" : "flex-1")}>
      <div className="relative z-[1] flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-[12px] text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.35),0_6px_14px_-6px_rgb(0_0_0/0.6)] [&>svg]:size-[18px]" style={{ background: tint }}>
          {icon}
        </span>
        <span className="truncate text-[19px] font-[450] tracking-[-0.01em] text-ink">{title}</span>
        <span className="ml-auto self-start pt-0.5 text-[12px] whitespace-nowrap text-muted">{corner}</span>
      </div>
      {/* the chart takes the card's right side, the number sits low on the left, as in the reference */}
      <div className="pointer-events-none absolute top-[72px] right-5 bottom-[86px] left-[34%]">{chart}</div>
      <div className="relative z-[1] mt-auto flex flex-col">
        <div className="flex items-baseline gap-1 whitespace-nowrap">
          <span className="text-[36px] leading-none font-[400] tracking-[-0.03em] text-ink tabular">{value}</span>
          {unit ? <span className="text-[15px] text-ink-2">{unit}</span> : null}
        </div>
        <div className="mt-2 flex items-center gap-1.5 text-[12.5px] whitespace-nowrap text-ink-2">{foot}</div>
      </div>
    </button>
  );
}

/** Rounded bars in the accent, the latest brightest (like the reference's activity rows). */
function Bars({ data, n = 10 }: { data: number[]; n?: number }) {
  const d = data.slice(-n);
  const lo = Math.min(...d), hi = Math.max(...d);
  return (
    <div className="flex h-full items-end justify-end gap-[6px]">
      {d.map((v, i) => (
        <span key={i} className="w-[8px] shrink-0 rounded-full bg-select transition-[height] duration-700" style={{ height: `${22 + ((v - lo) / (hi - lo || 1)) * 70}%`, opacity: 0.35 + (0.65 * i) / (d.length - 1) }} />
      ))}
    </div>
  );
}

/** Two soft curves: the value and its target, in amber and a lighter gold (the reference's sleep chart). */
function Curves({ a, b }: { a: number[]; b: number[] }) {
  const all = [...a, ...b];
  const lo = Math.min(...all), hi = Math.max(...all);
  const W = 200, H = 70;
  const path = (d: number[]) => {
    const pts = d.map((v, i) => [(i / (d.length - 1)) * W, 6 + (1 - (v - lo) / (hi - lo || 1)) * (H - 12)] as const);
    return pts.map(([x, y], i) => (i ? `S${(x - W / d.length / 2).toFixed(1)} ${y.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}` : `M${x} ${y}`)).join("");
  };
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-full w-full overflow-visible">
      <path d={path(b)} fill="none" stroke="#d8e27a" strokeWidth={2} vectorEffect="non-scaling-stroke" opacity={0.85} />
      <path d={path(a)} fill="none" stroke="#ffb547" strokeWidth={2} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** Stacked blocks per tower bay: lit for running, dim for idle (the reference's heart-rate blocks). */
function Blocks({ on, total }: { on: number; total: number }) {
  const cols = 6;
  const rows = Math.ceil(total / cols);
  return (
    <div className="grid h-full items-end gap-[6px]" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
      {Array.from({ length: cols }, (_, c) => (
        <div key={c} className="flex h-full flex-col justify-end gap-[4px]">
          {Array.from({ length: rows }, (_, r) => {
            const i = c * rows + r;
            const lit = i < on;
            return <span key={r} className={cn("min-h-[8px] flex-1 rounded-[5px]", lit ? "bg-[#ffb547]" : "bg-panel-4")} style={lit ? { boxShadow: "inset 0 1px 0 rgb(255 255 255 / 0.35)" } : undefined} />;
          })}
        </div>
      ))}
    </div>
  );
}

export function EmberCards() {
  const k = useTwin((s) => s.sim.kpis);
  const cv = useTwin((s) => s.sim.cv);
  const flyToZone = useTwin((s) => s.flyToZone);
  const setCvLens = useTwin((s) => s.setCvLens);
  const crops = useMemo(() => {
    const g1 = summarise(Object.values(cv.G1.plants), "TOMATO");
    const g2 = summarise(Object.values(cv.G2.plants), "TOMATO");
    const g3 = summarise(Object.values(cv.G3.plants), "CUCUMBER");
    return { tom: g1.readyKg7d + g2.readyKg7d, cuc: g3.readyKg7d, mix: g1.stages.map((v, i) => v + g2.stages[i]) };
  }, [cv]);
  const delta = (k.yieldTodayKg / Math.max(1, k.yieldPlanKg * 0.62) - 1) * 100;
  const target = k.history.gradeA.slice(-24).map(() => k.gradeATarget);
  const sum = crops.mix.reduce((a, b) => a + b, 0) || 1;
  return (
    <div data-ember-cards className="pointer-events-auto absolute z-20 flex gap-3">
      <EmberCard
        icon={<Sprout />}
        tint="linear-gradient(160deg,#ff8a3d,#c2410c)"
        title="Harvest"
        corner="Today"
        chart={<Bars data={k.history.yieldTodayKg} />}
        value={<Num value={k.yieldTodayKg} digits={0} />}
        unit="kg"
        foot={
          <>
            <ArrowUp className={cn("size-3.5", delta < 0 && "rotate-180")} /> {formatNumber(Math.abs(delta), 1)} % vs plan
          </>
        }
      />
      <EmberCard
        icon={<Award />}
        tint="linear-gradient(160deg,#ffcf6b,#d97706)"
        title="Grade-A"
        corner="Last 24 h"
        chart={<Curves a={k.history.gradeA.slice(-24)} b={target} />}
        value={<Num value={k.gradeA} digits={1} />}
        unit="%"
        foot={<>Target {formatNumber(k.gradeATarget, 0)} %</>}
      />
      <EmberCard
        icon={<Gauge />}
        tint="linear-gradient(160deg,#c084fc,#7e22ce)"
        title="Towers"
        corner="Running"
        chart={<Blocks on={k.activeTowers} total={k.totalTowers} />}
        value={<Num value={k.activeTowers} digits={0} />}
        unit={`/ ${k.totalTowers}`}
        foot={<>+ 30 glasshouse rows</>}
      />
      <EmberCard
        wide
        icon={<Camera />}
        tint="linear-gradient(160deg,#fb7185,#be123c)"
        title="Ripening"
        corner="Next 7 days"
        onClick={() => (flyToZone("GH"), setCvLens("ripeness"))}
        chart={
          <div className="flex h-full flex-col justify-end gap-2 pb-1">
            <div className="flex h-2.5 overflow-hidden rounded-full">
              {crops.mix.map((v, i) => (
                <div key={i} style={{ width: `${(v / sum) * 100}%`, background: RIPENESS_STAGES[i].color }} />
              ))}
            </div>
            <div className="flex justify-between text-[11.5px] text-muted">
              <span>Green</span>
              <span>Red ripe</span>
            </div>
          </div>
        }
        value={kgShort(crops.tom)}
        foot={
          <>
            Tomatoes · cucumbers {kgShort(crops.cuc)}
            <span className="sr-only">{CUCUMBER_STAGES.length}</span>
          </>
        }
      />
    </div>
  );
}

/** The ask line over the twin: a greeting and a cursor, which opens Ask Luna. */
export function EmberHero() {
  const look = useLook();
  const selectedId = useTwin((s) => s.selectedId);
  const focus = useTwin((s) => s.focus);
  const sky = useTwin((s) => s.sky);
  const exec = useTwin((s) => s.exec);
  const full = useTwin((s) => s.focusMode);
  const [word, setWord] = useState(0);
  const WORDS = ["anything", "why V2 is humid", "what ripens next", "when Stock B runs out"];
  useEffect(() => {
    if (look !== "ember") return;
    const t = window.setInterval(() => setWord((w) => (w + 1) % WORDS.length), 3200);
    return () => window.clearInterval(t);
  }, [look, WORDS.length]);
  if (look !== "ember" || sky || exec) return null;
  const h = new Date(clockNow()).getHours();
  const hi = h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
  const hidden = !!selectedId || focus !== "SITE" || full;
  return (
    <button
      type="button"
      data-ember-hero
      onClick={() => {
        twin().setRightPanel("luna");
        window.setTimeout(() => document.querySelector<HTMLInputElement>("[data-luna-input]")?.focus(), 220);
      }}
      className={cn("pointer-events-auto absolute left-1/2 z-[15] flex -translate-x-1/2 flex-col items-center text-center transition-[opacity,transform] duration-500", hidden && "pointer-events-none -translate-y-3 opacity-0")}
    >
      <span className="text-[22px] font-[500] tracking-[-0.01em] text-ink">{hi}, Maya. Need a hand?</span>
      <span className="mt-1 flex items-baseline text-[40px] leading-[1.15] font-[300] tracking-[-0.025em] whitespace-nowrap text-ink-2">
        <span className="mr-1 inline-block h-[40px] w-[2px] translate-y-[6px] animate-[blink_1.1s_steps(1)_infinite] bg-ink" />
        <span>Just ask me</span>
        <motion.span key={word} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.35 }} className="ml-[0.25em] text-ink">
          {WORDS[word]}
        </motion.span>
      </span>
    </button>
  );
}

/** Film grain and a warm key glow over the twin; static, so it costs one composited layer. */
export function LookAtmosphere() {
  const look = useLook();
  if (look === "ember") return <div data-ember-atmos aria-hidden className="pointer-events-none absolute inset-0 z-[1]" />;
  if (look === "scan") return <div data-scan-atmos aria-hidden className="pointer-events-none absolute inset-0 z-[1]" />;
  return null;
}

/** Field: the shift on the app bar, the way a production floor counts time. */
export function ShiftChip() {
  const look = useLook();
  const tick = useTwin((s) => s.sim.tick);
  void tick;
  if (look !== "field") return null;
  const d = new Date(clockNow());
  const h = d.getHours() + d.getMinutes() / 60;
  const day = h >= 6 && h < 18;
  const end = day ? 18 : h >= 18 ? 30 : 6;
  const left = end - h;
  const hh = Math.floor(left);
  const mm = Math.round((left - hh) * 60);
  const pct = ((12 - left) / 12) * 100;
  return (
    <div data-shift-chip className="flex h-9 shrink-0 items-center gap-2.5 rounded-[5px] bg-[rgb(255_255_255/0.08)] px-3 ring-1 ring-[rgb(255_255_255/0.14)] ring-inset max-[1500px]:hidden">
      <div className="flex flex-col leading-none">
        <span className="text-[10px] font-semibold tracking-[0.06em] text-[#b5bfcb] uppercase">{day ? "Day shift" : "Night shift"} · {day ? "06–18" : "18–06"}</span>
        <span className="mt-1 text-[12px] font-medium whitespace-nowrap text-white tabular">
          {hh} h {String(mm).padStart(2, "0")} m left · 14 on site
        </span>
      </div>
      <span className="relative h-[22px] w-[4px] overflow-hidden rounded-full bg-[rgb(255_255_255/0.18)]">
        <span className="absolute inset-x-0 bottom-0 rounded-full bg-[#7ee2a8]" style={{ height: `${pct}%` }} />
      </span>
    </div>
  );
}
